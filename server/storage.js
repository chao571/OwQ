import multer from 'multer'
import { one, visible, activeSession, all, run } from './store.js'
import sharp from 'sharp'
import { AwsClient } from 'aws4fetch'
import { env, check, token, hash } from './common.js'
const r2 = !!(env.R2_ENDPOINT || env.R2_BUCKET || env.R2_ACCESS_KEY_ID || env.R2_SECRET_ACCESS_KEY)
const bucket = r2
  ? env.R2_ENDPOINT?.replace(/\/$/, '') + '/' + env.R2_BUCKET
  : env.S3_BUCKET_URL?.replace(/\/$/, '')
const accessKeyId = r2 ? env.R2_ACCESS_KEY_ID : env.S3_KEY
const secretAccessKey = r2 ? env.R2_SECRET_ACCESS_KEY : env.S3_SECRET
const region = r2 ? 'auto' : env.S3_REGION
const external = r2 || !!(bucket || env.S3_KEY || env.S3_SECRET)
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
async function download(key) {
  const r = await request(key)
  const chunks = []
  let bytes = 0
  for await (const chunk of r.body) {
    bytes += chunk.length
    check(bytes <= 10 * MiB, 'Invalid object', 502)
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
const MiB = 1024 ** 2
const parse = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * MiB + 1, files: 4, fields: 1, fieldSize: 128 * 1024, parts: 11 },
  defParamCharset: 'utf8',
}).array('files', 4)
let pending = 0
export function multipart(req, res, next) {
  if (!req.is('multipart/form-data')) {
    check(
      !Object.hasOwn(req.body, 'file') && !Object.hasOwn(req.body, 'files'),
      'Use multipart for attachments',
    )
    return next()
  }
  const len = Number(req.get('content-length'))
  check(Number.isFinite(len) && len > 0 && len <= 9 * MiB, 'Request too large or missing length', 413)
  check(pending < 3, 'Upload busy', 429)
  pending++
  res.once('close', () => pending--)
  parse(req, res, (err) => {
    try {
      check(!err, 'Invalid upload / 文件超限或格式有误', err?.code?.startsWith('LIMIT_') ? 413 : 400)
      check(req.files.reduce((a, f) => a + f.size, 0) <= 8 * MiB, '8 MiB total', 413)
      req.body = JSON.parse(req.body.payload || '{}')
      check(activeSession(req), 'Session expired', 401)
      next()
    } catch (e) {
      next(e)
    }
  })
}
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
    thumb: bytes,
    bytes: bytes.length,
    digest: hash(bytes),
    key: null,
  }
}
export async function uploads(req) {
  check(activeSession(req), 'Session expired', 401)
  const list = []
  for (const f of req.files || []) {
    const item = await prepare(f.originalname, f.buffer)
    if (external) {
      item.key = token()
      run('insert into pending_objects values(?,?)', item.key, Date.now())
      await request(item.key, item.data)
      item.data = item.thumb = null
    }
    list.push(item)
  }
  return list
}
export function attach(post, event, items, dm = null) {
  for (const f of items) {
    if (f.key) check(run('delete from pending_objects where key=?', f.key).changes)
    run(
      'insert into files(post,event,name,data,objectKey,thumb,digest,bytes,mime,dm) values(?,?,?,?,?,?,?,?,?,?)',
      post,
      event,
      f.name,
      f.data,
      f.key,
      null,
      f.digest,
      f.bytes,
      f.mime,
      dm,
    )
  }
}
export function media(app) {
  app.get(['/api/files/:id', '/api/preview/:id'], async (req, res) => {
    const preview = req.path.startsWith('/api/preview/')
    const allowed = () => {
      const f = one(
        "select id,post,dm,name,digest,bytes,objectKey,thumb is not null legacy from files where id=? and mime='image/webp' and not exists(select 1 from events where id=files.event and redacted!=0)",
        req.params.id,
      )
      if (!f || (req.uid && !activeSession(req))) return
      if (f.dm)
        return (
          one(
            'select 1 from direct_messages where id=? and hidden=0 and (sender=? or recipient=?)',
            f.dm,
            req.uid,
            req.uid,
          ) && f
        )
      return visible(f.post, req.uid) && f
    }
    const f = allowed()
    check(f, 'Not found', 404)
    const etag = !f.legacy && f.digest ? '"' + f.digest + '"' : null
    if (preview && etag) {
      res.set({ 'Cache-Control': 'private, no-cache', ETag: etag, Vary: 'Cookie' })
      if (req.get('if-none-match') === etag) return res.status(304).end()
    }
    // Older rows may still contain original EXIF or a non-WebP source. Serve their safe thumbnail only.
    const bytes = f.legacy
      ? one('select thumb from files where id=?', f.id).thumb
      : f.objectKey
        ? await download(f.objectKey)
        : one('select data from files where id=?', f.id).data
    check(
      bytes && (f.legacy || (bytes.length === f.bytes && hash(bytes) === f.digest)),
      'Invalid object',
      502,
    )
    check(allowed(), 'Not found', 404)
    res.set({
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'X-Content-Type-Options': 'nosniff',
    })
    if (!preview) res.attachment(f.name.replace(/\.[^.]+$/, '.webp'))
    res.type('image/webp').end(bytes)
  })
}
