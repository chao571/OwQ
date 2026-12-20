import { postImageLimit } from '../shared/image-limits.js'
import multer from 'multer'
import { prepare } from './images.js'
export { prepare }
import { AwsClient } from 'aws4fetch'
import { all, run, one } from './store.js'
import { env, check, token } from './common.js'
import { platform, hourly } from './platform.js'
// On Cloudflare the R2 bucket is a binding, so no keys or endpoint are needed.
const binding = platform?.bucket || null
const r2 =
  !!binding || !!(env.R2_ENDPOINT || env.R2_BUCKET || env.R2_ACCESS_KEY_ID || env.R2_SECRET_ACCESS_KEY)
const bucket = r2
  ? env.R2_ENDPOINT?.replace(/\/$/, '') + '/' + env.R2_BUCKET
  : env.S3_BUCKET_URL?.replace(/\/$/, '')
const accessKeyId = r2 ? env.R2_ACCESS_KEY_ID : env.S3_KEY
const secretAccessKey = r2 ? env.R2_SECRET_ACCESS_KEY : env.S3_SECRET
const region = r2 ? 'auto' : env.S3_REGION
export const external = r2 || !!(bucket || env.S3_KEY || env.S3_SECRET)
if (external && !binding)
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
  external &&
  !binding &&
  new AwsClient({ accessKeyId, secretAccessKey, region, service: 's3', retries: 1 })
async function request(key, body, method = body ? 'PUT' : 'GET') {
  if (binding) {
    if (method === 'DELETE') return binding.delete('owq/' + key)
    if (method === 'PUT') return binding.put('owq/' + key, body)
    const object = await binding.get('owq/' + key)
    check(object, 'Storage unavailable', 503)
    return object
  }
  check(client, 'Storage disabled', 503)
  const r = await client.fetch(bucket + '/owq/' + key, {
    method,
    body,
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  })
  check(r.ok || (method === 'DELETE' && r.status === 404), 'Storage unavailable', 503)
  return r
}
export async function download(key) {
  const r = await request(key)
  if (binding) {
    check(r.size <= 10485760, 'Invalid object', 502)
    return Buffer.from(await r.arrayBuffer())
  }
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
export async function sweepObjects() {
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
if (external && (env.S3_CLEANUP === 'yes' || (r2 && env.S3_CLEANUP !== 'no'))) {
  const clean = () => sweepObjects().catch(() => console.warn('Object cleanup deferred'))
  if (!platform) setImmediate(clean)
  hourly(clean)
}

const parser = multer({
  defParamCharset: 'utf8',
  preservePath: true,
  limits: {
    fields: 1,
    fieldSize: 65536,
    files: postImageLimit,
    fileSize: 10485761,
    parts: postImageLimit + 2,
  },
  storage: {
    _handleFile(req, file, done) {
      let size = 0
      const chunks = []
      file.stream.on('data', (chunk) => {
        size += chunk.length
        req.total += chunk.length
        if (req.total <= 20971520 && size <= 10485760) chunks.push(chunk)
      })
      file.stream.on('end', () => done(null, { size, buffer: Buffer.concat(chunks) }))
    },
    _removeFile(req, file, done) {
      delete file.buffer
      done()
    },
  },
}).array('files', postImageLimit)
let inflight = 0
export function multipart(req, res, next) {
  check(inflight < 4, 'Uploads busy', 429)
  check(!req.headers['content-encoding'], 'Unexpected encoding')
  check(Number(req.headers['content-length'] || 0) <= 21 * 1048576, 'Upload too large', 413)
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
        req.total <= 20971520 && req.files.every((f) => f.size && f.size <= 10485760),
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

export function imageQuota(uid) {
  const fallback = Number(one("select value from meta where key='image-mb'")?.value ?? 20)
  const row = uid ? one('select used,mb from image_usage where uid=?', uid) : null
  return { fallback, mb: row?.mb ?? null, used: row?.used ?? 0 }
}
// Check before R2 PUT, then charge in the same transaction as the post or message.
export function checkImages(uid, items, commit = false) {
  if (!items.length) return
  const { used, mb, fallback } = imageQuota(uid)
  const total = used + items.reduce((sum, f) => sum + f.bytes, 0)
  check(total <= (mb ?? fallback) * 1048576, '图片上传额度不足 / Image upload limit reached', 413)
  if (commit)
    run(
      'insert into image_usage(uid,used) values(?,?) on conflict(uid) do update set used=excluded.used',
      uid,
      total,
    )
}
export async function screenshots(req, maximum = postImageLimit) {
  check((req.files?.length || 0) <= maximum, 'Maximum ' + maximum + ' screenshots', 413)
  const list = []
  for (const f of req.files || []) list.push(await prepare(f.originalname, f.buffer))
  if (list.length && (env.NODE_ENV === 'production' || platform))
    check(r2, '生产环境需要配置 R2 图片存储', 503)
  checkImages(req.uid, list)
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
