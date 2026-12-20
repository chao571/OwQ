// A deploy does not always move a running Durable Object to the new code: open event streams can
// keep the old one alive for minutes, serving old pages and an old API. The Worker always runs the
// newest code, so it tells the object which version it is, and an older object restarts itself.
export const HEADER = 'x-owq-version'

export function stamp(meta) {
  return meta?.id && meta?.timestamp ? meta.timestamp + ' ' + meta.id : ''
}

// True when the version in `sent` was deployed after `own`.
export function isNewer(sent, own) {
  if (!sent || !own) return false
  const [at, id] = sent.split(' ')
  const [mine, myId] = own.split(' ')
  if (id === myId) return false
  const a = Date.parse(at),
    b = Date.parse(mine)
  return Number.isFinite(a) && Number.isFinite(b) && a > b
}
