import { one, all, run, atomic } from './store.js'
import { normalized, hash } from './common.js'

// Public evidence only. Re-evaluate both sides when a later transaction exposes a cycle.
let version = -1
let evidence = new Map()
function build() {
  const rows =
    all(`select e.id,e.post,e.user,e.body,e.dest,e.pr,p.owner,p.state,p.settlement,p.repo,p.project,
 r.at,a.cents from events e join posts p on p.id=e.post left join recognition r on r.event=e.id
 left join awards a on a.event=e.id where e.kind='submit' and e.redacted=0 and p.hidden=0 and p.private=0 and e.user!=p.owner order by e.id`)
  const pairs = new Map(),
    wallets = new Map(),
    works = new Set(),
    prs = new Set()
  function group(index, key, row) {
    if (!index.has(key)) index.set(key, [])
    index.get(key).push(row)
  }
  run('delete from flags')
  function flag(row, reason) {
    row.flagged = true
    run('insert or ignore into flags values(?,?,?)', row.post, row.id, reason)
  }
  for (const row of rows) {
    const key = row.user + ':' + hash(normalized(row.body))
    if (works.has(key)) flag(row, 'repeated work')
    works.add(key)
    if (row.dest) group(wallets, row.dest.toLowerCase(), row)
    if (row.pr) {
      const pr = JSON.parse(row.pr)
      const key = (JSON.parse(row.project)?.id || row.repo.toLowerCase()) + '#' + pr.number
      if (prs.has(key)) flag(row, 'reused PR')
      prs.add(key)
      row.merged = pr.state === 'merged' && !!pr.authorId && !!pr.sha
    }
    if (row.at) group(pairs, row.owner + ':' + row.user, row)
  }
  for (const list of wallets.values())
    if (new Set(list.map((x) => x.user)).size > 1) for (const r of list) flag(r, 'shared payout wallet')
  for (const list of pairs.values()) {
    const { user, owner } = list[0]
    if (pairs.has(user + ':' + owner)) for (const r of list) flag(r, 'reciprocal recognition')
    // Mark every member of a 24h cluster, not only the last acceptance.
    list.sort((a, b) => a.at - b.at)
    let start = 0,
      marked = -1
    const counts = new Map()
    for (let i = 0; i < list.length; i++) {
      const { at, post } = list[i]
      counts.set(post, (counts.get(post) || 0) + 1)
      while (at - list[start].at >= 86400000) {
        const key = list[start++].post,
          n = counts.get(key) - 1
        if (n) counts.set(key, n)
        else counts.delete(key)
      }
      if (counts.size >= 4) {
        for (let j = Math.max(start, marked + 1); j <= i; j++) flag(list[j], 'concentrated recognition')
        marked = i
      }
    }
  }
  const data = new Map()
  function add(id, key, value) {
    if (!data.has(id)) data.set(id, {})
    const item = data.get(id)
    ;(item[key] ??= new Set()).add(value)
  }
  for (const r of rows) {
    if (r.flagged) continue
    if (r.merged) add(r.user, 'merged', r.id)
    if (!r.at) continue
    add(r.user, 'accepted', r.owner)
    if (r.state === 'done') add(r.owner, 'completed', r.user)
    if (r.cents && r.settlement === 'paid') {
      add(r.owner, 'paid', r.user)
      add(r.user, 'received', r.owner)
    }
  }
  return data
}
export const weights = { accepted: 15, completed: 10, merged: 12, paid: 8, received: 8 }
export function trust(id) {
  const n = one('select n from credit_version').n
  if (n !== version) {
    evidence = atomic(build)
    version = n
  }
  const parts = { base: 100, github: one('select github from users where id=?', id)?.github ? 20 : 0 }
  const counts = {}
  for (const [key, weight] of Object.entries(weights)) {
    const count = (counts[key] = evidence.get(id)?.[key]?.size || 0)
    parts[key] = Math.floor(weight * Math.sqrt(count))
  }
  const { hidden, breaches } = one(
    `select
 (select count(*) from posts where owner=? and hidden=1)+(select count(*) from events where user=? and redacted=1)+(select count(*) from direct_messages where sender=? and hidden=1) hidden,
 (select count(*) from defaults_reviewed where user=?) breaches`,
    id,
    id,
    id,
    id,
  )
  parts.moderation = -20 * hidden
  parts.breach = -50 * breaches
  return {
    total: Math.max(
      0,
      Math.min(
        1000,
        Object.values(parts).reduce((n, v) => n + v, 0),
      ),
    ),
    parts,
    counts,
  }
}
