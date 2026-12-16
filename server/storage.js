import multer from 'multer'
import sharp from 'sharp'
import { AwsClient } from 'aws4fetch'
import { all, run } from './store.js'
import { env, check, token, hash } from './common.js'
const r2 = !!(env.R2_ENDPOINT || env.R2_BUCKET || env.R2_ACCESS_KEY_ID || env.R2_SECRET_ACCESS_KEY)
const bucket = r2
  ? env.R2_ENDPOINT?.replace(/\/$/, '') + '/' + env.R2_BUCKET
  : env.S3_BUCKET_URL?.replace(/\/$/, '')
const accessKeyId = r2 ? env.R2_ACCESS_KEY_ID : env.S3_KEY
const secretAccessKey = r2 ? env.R2_SECRET_ACCESS_KEY : env.S3_SECRET
const region = r2 ? 'auto' : env.S3_REGION
export const external = r2 || !!(bucket || env.S3_KEY || env.S3_SECRET)
if (external)
  check(
    /^https:\/\//.test(bucket) &&
      accessKeyId &&
      secretAccessKey &&
      region &&
      (!r2 ||
        (/^[a-z0-9-]{3,63}$/.test(env.R2_BUCKET || '') && new URL(env.R2_ENDPOINT).pathname === '/')),
    'Incomplete private object storage configuration',
  )
const client =
  external && new AwsClient({ accessKeyId, secretAccessKey, region, service: 's3', retries: 1 })
async function request(key, body, method = body ? 'PUT' : 'GET') {
  check(client, 'Storage disabled', 503)
  const r = await client.fetch(bucket + '/owq/' + key, {
    method,
    body,
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  })
  check(r.ok, 'Storage unavailable', 503)
  return r
}
export async function download(key) {
  const r = await request(key)
  const chunks = []
  let bytes = 0
  for await (const chunk of r.body) {
    bytes += chunk.length
    check(bytes <= 10485760, 'Invalid object', 502)
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}
// Only uncommitted objects created by this service are eligible for cleanup.
let cleaning = false
async function sweep() {
  if (cleaning) return
  cleaning = true
  try {
    for (const { key } of all(
      'select key from pending_objects where at<? and not exists(select 1 from files where objectKey=key) order by at limit 20',
      Date.now() - 86400000,
    )) {
      await request(key, undefined, 'DELETE')
      run('delete from pending_objects where key=?', key)
    }
  } finally {
    cleaning = false
  }
}
if (external && env.S3_CLEANUP === 'yes')
  setInterval(() => sweep().catch(() => console.warn('S3 cleanup deferred')), 3600000).unref()

const parser = multer({
  defParamCharset: 'utf8',
  preservePath: true,
  limits: { fields: 1, fieldSize: 65536, files: 4, fileSize: 2097153, parts: 6 },
  storage: {
    _handleFile(req, file, done) {
      let size = 0
      const chunks = []
      file.stream.on('data', (chunk) => {
        size += chunk.length
        req.total += chunk.length
        if (req.total <= 8388608 && size <= 2097152) chunks.push(chunk)
      })
      file.stream.on('end', () => done(null, { size, buffer: Buffer.concat(chunks) }))
    },
    _removeFile(req, file, done) {
      delete file.buffer
      done()
    },
  },
}).array('files', 4)
let inflight = 0
export function multipart(req, res, next) {
  check(inflight < 4, 'Uploads busy', 429)
  check(!req.headers['content-encoding'], 'Unexpected encoding')
  check(Number(req.headers['content-length'] || 0) <= 9 * 1048576, 'Upload too large', 413)
  req.total = 0
  inflight++
  let released = false
  const release = () => {
    if (!released) {
      inflight--
      released = true
    }
  }
  res.once('close', release)
  parser(req, res, (error) => {
    try {
      check(!error, 'Invalid multipart upload', error?.code?.startsWith('LIMIT_') ? 413 : 400)
      check(
        req.total <= 8388608 && req.files.every((f) => f.size && f.size <= 2097152),
        'Invalid attachment size',
        413,
      )
      if (req.body.payload === undefined) req.body.payload = '{}'
      check(typeof req.body.payload === 'string')
      const payload = JSON.parse(req.body.payload)
      check(payload && typeof payload === 'object' && !Array.isArray(payload))
      req.body = payload
      next()
    } catch (e) {
      next(e)
    }
  })
}

const MiB = 1048576
export async function prepare(name, data) {
  check(name.length <= 150 && !/[/\\\x00-\x1f\u202a-\u202e\u2066-\u2069]/u.test(name), 'Bad filename')
  check(data.length > 0 && data.length <= 2 * MiB, '2 MiB per image', 413)
  const format =
    data.subarray(0, 8).toString('hex') === '89504e470d0a1a0a'
      ? 'png'
      : data.subarray(0, 3).toString('hex') === 'ffd8ff'
        ? 'jpeg'
        : ['GIF87a', 'GIF89a'].includes(data.subarray(0, 6).toString('latin1'))
          ? 'gif'
          : data.subarray(0, 4).toString() === 'RIFF' && data.subarray(8, 12).toString() === 'WEBP'
            ? 'webp'
            : null
  check(format, 'Screenshots only / 仅支持 PNG、JPEG、WebP、GIF 图片')
  let bytes
  try {
    const img = sharp(data, { limitInputPixels: 20000000, failOn: 'warning' })
    const m = await img.metadata()
    check(m.format === format && m.width * m.height <= 20000000 && m.width <= 12000 && m.height <= 12000)
    bytes = await img
      .rotate()
      .resize(2400, 2400, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 88 })
      .toBuffer()
  } catch {
    check(false, 'Invalid or oversized image / 图片无效或像素超限')
  }
  check(bytes.length <= 2 * MiB, 'Converted image exceeds 2 MiB', 413)
  return {
    name: (name.replace(/\.[^.]+$/, '') || 'screenshot') + '.webp',
    data: bytes,
    mime: 'image/webp',
    thumb: null,
    bytes: bytes.length,
    digest: hash(bytes),
    key: null,
  }
}
export async function screenshots(req) {
  check((req.files?.length || 0) <= 4, 'Maximum 4 screenshots', 413)
  const list = []
  for (const f of req.files || []) list.push(await prepare(f.originalname, f.buffer))
  if (list.length && env.NODE_ENV === 'production') check(r2, '生产环境需要配置 R2 图片存储', 503)
  for (const item of list) {
    if (external) {
      item.key = token()
      run('insert into pending_objects values(?,?)', item.key, Date.now())
      await request(item.key, item.data)
      item.data = item.thumb = null
    }
  }
  return list
}
