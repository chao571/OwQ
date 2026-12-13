import multer from 'multer'
import { one, visible, activeSession, all, run } from './store.js'
import sharp from 'sharp'
import { AwsClient } from 'aws4fetch'
import { env, check, token, hash } from './common.js'
const external = !!env.S3_BUCKET_URL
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
  limits: { fileSize: 10 * MiB + 1, files: 8, fields: 1, fieldSize: 128 * 1024, parts: 11 },
  defParamCharset: 'utf8',
}).array('files', 8)
let pending = 0
export function multipart(req, res, next) {
  if (!req.is('multipart/form-data')) {
    check(
      !Object.hasOwn(req.body, 'file') && !Object.hasOwn(req.body, 'files'),
      'Use multipart for attachments',
    )
    return next()
  }
  check(Number(req.get('content-length')) <= 26 * MiB, 'Request too large or missing length', 413)
  check(pending < 3, 'Upload busy', 429)
  pending++
  res.once('close', () => pending--)
  parse(req, res, (err) => {
    try {
      check(!err, 'Invalid upload / 文件超限或格式有误', err?.code?.startsWith('LIMIT_') ? 413 : 400)
      check(req.files.reduce((a, f) => a + f.size, 0) <= 25 * MiB, '25 MiB total', 413)
      req.body = JSON.parse(req.body.payload || '{}')
      check(activeSession(req), 'Session expired', 401)
      next()
    } catch (e) {
      next(e)
    }
  })
}
const formats = {
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4',
  mp4: 'video/mp4',
  webm: 'video/webm',
  html: 'text/html',
  htm: 'text/html',
  svg: 'image/svg+xml',
}
export async function prepare(name, data) {
  check(name.length <= 150 && !/[/\\\x00-\x1f\u202a-\u202e\u2066-\u2069]/u.test(name), 'Bad filename')
  check(data.length > 0 && data.length <= 10 * MiB, '10 MiB per file', 413)
  const ext = name.split('.').pop().toLowerCase()
  let mime = Object.hasOwn(formats, ext) ? formats[ext] : null,
    thumb = null
  if (/^(png|jpe?g|gif|webp|avif)$/.test(ext)) {
    try {
      const img = sharp(data, { limitInputPixels: 28000000 })
      if (['png', 'jpeg', 'gif', 'webp', 'heif'].includes((await img.metadata()).format)) {
        thumb = await img
          .rotate()
          .resize(2400, 2400, { fit: 'inside', withoutEnlargement: true })
          .webp({ quality: 88 })
          .toBuffer()
        mime = 'image/webp'
      }
    } catch {
      /* Invalid images are download only. */
    }
  }
  return { name, data, mime, thumb, bytes: data.length, digest: hash(data), key: null }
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
      item.data = null
    }
    list.push(item)
  }
  return list
}
export function attach(post, event, items) {
  for (const f of items) {
    if (f.key) check(run('delete from pending_objects where key=?', f.key).changes)
    run(
      'insert into files(post,event,name,data,objectKey,thumb,digest,bytes,mime) values(?,?,?,?,?,?,?,?,?)',
      post,
      event,
      f.name,
      f.data,
      f.key,
      f.thumb,
      f.digest,
      f.bytes,
      f.mime,
    )
  }
}
export function media(app) {
  app.get(['/api/files/:id', '/api/preview/:id'], async (req, res) => {
    const preview = req.path.startsWith('/api/preview/')
    const allowed = () =>
      one(
        'select id,post,name,mime,digest,bytes,objectKey from files where id=? and not exists(select 1 from events where id=files.event and redacted!=0)',
        req.params.id,
      )
    const f = allowed()
    check(f && visible(f.post, req.uid) && (!preview || f.mime), 'Not found', 404)
    res.set({
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
    })
    if (preview && f.mime === 'image/webp')
      return res.type('webp').end(one('select thumb from files where id=?', f.id).thumb)
    const doc = preview && ['text/html', 'image/svg+xml'].includes(f.mime)
    if (doc) {
      check(req.get('sec-fetch-dest') === 'iframe', 'Open inside OwQ', 403)
      res.removeHeader('X-Frame-Options')
      res.removeHeader('Origin-Agent-Cluster')
      res.set(
        'Content-Security-Policy',
        "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; frame-ancestors 'self'; form-action 'none'; base-uri 'none'",
      )
      res.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()')
    }
    const bytes = f.objectKey
      ? await download(f.objectKey)
      : one('select data from files where id=?', f.id).data
    check(
      bytes && (!f.digest || (bytes.length === f.bytes && hash(bytes) === f.digest)),
      'Invalid object',
      502,
    )
    check((!req.uid || activeSession(req)) && visible(f.post, req.uid) && allowed(), 'Not found', 404)
    if (!preview)
      res.set(
        'Content-Disposition',
        "attachment; filename*=UTF-8''" + encodeURIComponent(f.name).replaceAll("'", '%27'),
      )
    res.set(
      'Content-Type',
      preview ? f.mime + (doc ? '; charset=utf-8' : '') : 'application/octet-stream',
    )
    if (!doc) {
      res.set('Accept-Ranges', 'bytes')
      if (req.get('range')) {
        const ranges = req.range(bytes.length)
        if (!Array.isArray(ranges) || ranges.type !== 'bytes' || ranges.length !== 1)
          return res
            .status(416)
            .set('Content-Range', 'bytes */' + bytes.length)
            .end()
        const { start, end } = ranges[0]
        return res
          .status(206)
          .set('Content-Range', `bytes ${start}-${end}/${bytes.length}`)
          .end(bytes.subarray(start, end + 1))
      }
    }
    res.end(bytes)
  })
}
