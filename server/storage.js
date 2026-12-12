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
  const data = Buffer.from(f.data, 'base64')
  check(data.length > 0 && data.length <= 2097152, '2 MB limit')
  let thumb = null
  if (
    preview &&
    /\.(png|jpe?g|webp)$/i.test(f.name) &&
    (data[0] === 137 || data[0] === 255 || data.subarray(0, 4).toString() === 'RIFF')
  ) {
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
    check(bytes <= 2097152, 'Invalid object', 502)
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}
export async function uploads({ file, files = [] }, preview = false) {
  const items = file ? [file, ...files] : files
  check(
    items.length <= 8 && items.reduce((n, f) => n + Buffer.byteLength(f.data, 'base64'), 0) <= 2097152,
    '2 MiB total limit',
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
