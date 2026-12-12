import { z } from 'zod'
import { normalized, check } from './common.js'
import { all, one, run, access } from './store.js'

export const knowledge = z
  .object({
    prompt: z.string().trim().max(3000).optional(),
    method: z.string().trim().max(2000).optional(),
    tools: z.array(z.string().trim().min(1).max(80)).max(12).optional(),
    lessons: z.string().trim().max(2000).optional(),
  })
  .optional()

export function search(q, filters, args, work = false) {
  check(!q.includes('\x00'))
  const terms = [...new Set(normalized(q).split(' ').filter(Boolean))].slice(0, 8)
  for (const term of terms) {
    const indexed = Array.from(term).length >= 3
    filters.push(
      (work ? 'e.id in (select rowid' : 'p.id in (select post') +
        ' from docs where ' +
        (indexed ? 'docs match ?' : 'instr(title,?) or instr(tags,?) or instr(body,?)') +
        ')',
    )
    if (indexed) args.push('"' + term.replaceAll('"', '""') + '"')
    else args.push(term, term, term)
  }
  return terms
}

export function rank(sort, u, terms, args) {
  let order = 'p.created desc,p.id desc'
  if (sort === 'price') return 'p.price desc,' + order
  if (sort === 'hot') {
    // Each participant has one vote per thread. Recent, reviewed work carries more weight.
    args.push(Date.now() - 30 * 86400000, Date.now())
    return (
      `(select count(distinct e.user)+2*count(distinct case when r.event is not null then e.user end)
    from events e left join recognition r on r.event=e.id where e.post=p.id and e.redacted=0 and e.kind in ('comment','submit') and e.user!=p.owner and e.created>? and not exists(select 1 from flags f where f.event=e.id))
    *1.0/(2+max(0,?-p.created)/86400000.0) desc,` + order
    )
  }
  if (sort === 'match' && u) {
    const weights = new Map()
    const interests = all(
      `select p.tags,max(e.created) at,max(case when r.event is not null then 4 when e.kind='submit' then 3 when e.kind='join' then 2 else 1 end) weight
   from events e join posts p on p.id=e.post left join recognition r on e.id=r.event
   where e.user=? and e.redacted=0 and ${access} and e.kind in ('join','submit','comment','post')
   group by p.id order by at desc limit 50`,
      u,
      u,
      u,
    )
    interests.forEach(({ tags, weight }, i) => {
      for (const tag of new Set(tags.split(',').map(normalized).filter(Boolean)))
        weights.set(tag, (weights.get(tag) || 0) + weight / (1 + i / 10))
    })
    const scores = [...weights]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 16)
      .map(([tag, w]) => {
        args.push(tag, w)
        return "(instr(','||fold(p.tags)||',',','||?||',')>0)*?"
      })
    if (scores.length)
      return '(' + scores.join('+') + ")*(case when p.state='open' then 1 else 0.3 end) desc," + order
  }
  if (terms.length) {
    const scores = terms.map((t) => {
      args.push(t, t, t, t)
      return '(fold(title)=?)*15+(instr(fold(title),?)>0)*7+(instr(fold(tags),?)>0)*4+(instr(fold(body),?)>0)*2'
    })
    order = scores.join('+') + ' desc,' + order
  }
  return order
}

function grams(text) {
  const s = Array.from(normalized(text).replace(/[\p{P}\s]/gu, '')).slice(0, 240)
  return new Set(s.slice(1).map((v, i) => s[i] + v))
}
export function peers(p) {
  const title = grams(p.title)
  const tags = new Set(p.tags.split(',').map(normalized).filter(Boolean))
  return all(
    'select id,title,tags from posts where private=0 and hidden=0 and id!=? order by created desc limit 300',
    p.id,
  )
    .map((row) => {
      const other = grams(row.title)
      const common = [...title].filter((g) => other.has(g)).length
      const similarity =
        normalized(p.title) === normalized(row.title)
          ? 1
          : (2 * common) / Math.max(1, title.size + other.size)
      const shared = row.tags.split(',').filter((t) => tags.has(normalized(t))).length
      return { id: row.id, title: row.title, similarity, score: similarity + Math.min(shared, 3) * 0.15 }
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 8)
}
export function inspect(p, event, kind, user) {
  const flag = (reason) => run('insert or ignore into flags values(?,?,?)', p.id, event, reason)
  if (kind === 'post') {
    const best = peers(p)[0]
    if (best?.similarity >= 0.82) flag('similar title')
    if (best?.score >= 0.3)
      run("insert or replace into insights values(?,'related',?)", p.id, String(best.id))
  }
  if (['post', 'comment', 'submit'].includes(kind)) {
    const body = kind === 'post' ? p.body : one('select body from events where id=?', event).body
    if ((body.match(/https?:\/\//gi) || []).length > 6 || /(.)\1{24}/u.test(body))
      flag('repetitive content')
    if (
      one(
        "select 1 from events where user=? and created>? and kind in ('comment','post','submit') limit 1 offset 11",
        user,
        Date.now() - 60000,
      )
    )
      flag('activity burst')
  }
  if (kind === 'submit') {
    if (
      one(
        `select 1 from files f join files g on g.digest=f.digest and g.event!=f.event join events e on e.id=g.event join posts a on a.id=g.post where f.event=? and a.private=0 and a.hidden=0 and e.redacted=0 and e.user!=? and f.bytes>=256`,
        event,
        user,
      )
    )
      flag('shared attachment')
    if (
      one(
        `select 1 from events x join events e on e.post=x.post and e.user!=x.user and e.dest=x.dest collate nocase where x.id=? and x.dest is not null and e.redacted=0`,
        event,
      )
    )
      flag('shared payout wallet')
    if (
      p.repo &&
      one(
        `select 1 from events e join posts a on a.id=e.post join events x on x.id=? where a.private=0 and a.hidden=0 and e.redacted=0 and e.id!=x.id and a.repo=? and e.pr is not null and json_extract(e.pr,'$.number')=json_extract(x.pr,'$.number')`,
        event,
        p.repo,
      )
    )
      flag('reused PR')
  }
  if (kind === 'award' || kind === 'accept') {
    if (
      one(
        `select 1 from events e join posts a on a.id=e.post join recognition r on r.event=e.id where a.private=0 and a.hidden=0 and a.owner=? and e.user=? and e.redacted=0`,
        user,
        p.owner,
      )
    )
      flag('reciprocal recognition')
    if (
      one(
        `select count(distinct e.post) n from events e join posts a on a.id=e.post join recognition r on r.event=e.id where a.private=0 and a.hidden=0 and a.owner=? and e.user=? and e.redacted=0 and r.at>?`,
        p.owner,
        user,
        Date.now() - 86400000,
      ).n >= 4
    )
      flag('concentrated recognition')
  }
}
export function sourcesFor(event) {
  return all(
    `select e.id,e.post,e.user,e.stage from sources s join events e on s.source=e.id join posts p on p.id=e.post join events child on child.id=s.event where s.event=? and child.redacted=0 and e.redacted=0 and p.hidden=0 and (p.private=0 or child.post=e.post)`,
    event,
  )
}
