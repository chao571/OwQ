import sharp from 'sharp'
import { AwsClient } from 'aws4fetch'
import { env, check, token } from './common.js'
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
async function request(key, body) {
  check(client, 'Storage disabled', 503)
  const r = await client.fetch(env.S3_BUCKET_URL + '/owq/' + key, {
    method: body ? 'PUT' : 'GET',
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
  if (!external) return { name: f.name, data, key: null, thumb }
  const key = token()
  await request(key, data)
  return { name: f.name, key, data: null, thumb }
}
export async function download(key) {
  return Buffer.from(await (await request(key)).arrayBuffer())
}
