import multer from 'multer'
import sharp from 'sharp'
import { AwsClient } from 'aws4fetch'
import { all, run } from './store.js'
import { env, check, token, hash } from './common.js'
export const external = !!env.S3_BUCKET_URL
if (external)
  check(
    /^https:\/\//.test(env.S3_BUCKET_URL) && env.S3_KEY && env.S3_SECRET && env.S3_REGION,
    'Missing private S3 configuration',
  )
const client =
  external &&
  new AwsClient({
    accessKeyId: env.S3_KEY,
    secretAccessKey: env.S3_SECRET,
    region: env.S3_REGION,
    service: 's3',
    retries: 1,
  })
async function request(key, body, method = body ? 'PUT' : 'GET') {
  check(client, 'Storage disabled', 503)
  const r = await client.fetch(env.S3_BUCKET_URL + '/owq/' + key, {
    method,
    body,
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  })
  check(r.ok, 'Storage unavailable', 503)
  return r
}
export async function upload(f, preview = false) {
  if (!f) return
  const data = f.buffer || Buffer.from(f.data, 'base64')
  check(data.length > 0 && data.length <= 10485760, '10 MiB limit')
  let thumb = null
  // Pasted screenshots often have no extension. Only pass known raster signatures to sharp.
  const raster =
    data.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) ||
    (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) ||
    (data.toString('latin1', 0, 4) === 'RIFF' && data.toString('latin1', 8, 12) === 'WEBP')
  if (preview && raster) {
    try {
      const image = sharp(data, { limitInputPixels: 12000000 })
      if (['png', 'jpeg', 'webp'].includes((await image.metadata()).format))
        thumb = await image
          .rotate()
          .resize(800, 600, { fit: 'inside', withoutEnlargement: true })
          .webp({ quality: 80 })
          .toBuffer()
    } catch {
      /* Unsupported content stays download-only. */
    }
  }
  const meta = { name: f.name, thumb, digest: hash(data), bytes: data.length }
  if (!external) return { ...meta, data, key: null }
  const key = token()
  run('insert into pending_objects values(?,?)', key, Date.now())
  await request(key, data)
  return { ...meta, key, data: null }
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
export async function uploads({ file, files = [] }, preview = false) {
  const items = file ? [file, ...files] : files
  check(
    items.length <= 8 &&
      items.reduce((n, f) => n + (f.buffer?.length ?? Buffer.byteLength(f.data, 'base64')), 0) <=
        (items.some((f) => f.buffer) ? 26214400 : 2097152),
    'File size limit exceeded',
    413,
  )
  const result = []
  for (const f of items) result.push(await upload(f, preview))
  return result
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
  limits: { fields: 1, fieldSize: 65536, files: 8, fileSize: 10485761, parts: 10 },
  storage: {
    _handleFile(req, file, done) {
      let size = 0
      const chunks = []
      file.stream.on('data', (chunk) => {
        size += chunk.length
        req.total += chunk.length
        if (req.total <= 26214400 && size <= 10485760) chunks.push(chunk)
      })
      file.stream.on('end', () => done(null, { size, buffer: Buffer.concat(chunks) }))
    },
    _removeFile(req, file, done) {
      delete file.buffer
      done()
    },
  },
}).array('files', 8)
let inflight = 0
export function multipart(req, res, next) {
  check(inflight < 4, 'Uploads busy', 429)
  check(!req.headers['content-encoding'], 'Unexpected encoding')
  check(Number(req.headers['content-length'] || 0) <= 26 * 1048576, 'Upload too large', 413)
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
        req.total <= 26214400 && req.files.every((f) => f.size && f.size <= 10485760),
        'Invalid attachment size',
        413,
      )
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
