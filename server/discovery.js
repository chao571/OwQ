import { z } from 'zod'
import { normalized, check } from './common.js'
import { all, one, run, access } from './store.js'
export const modelChoices = [
  'GPT-5',
  'Claude',
  'Gemini',
  'DeepSeek',
  'Qwen',
  'Kimi',
  'GLM',
  'Grok',
  'Llama',
  '豆包',
  'Midjourney',
  'Stable Diffusion',
  'FLUX',
  'Sora',
  'Veo',
  '可灵',
]

export const knowledge = z
  .object({
    models: z
      .array(z.enum(modelChoices))
      .max(modelChoices.length)
      .transform((xs) => [...new Set(xs)])
      .optional(),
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
  if (sort === 'bounty')
    return "(select max(amount) from pools where post=p.id and state='open') desc,p.created,p.id"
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

export function sourcesFor(event) {
  return all(
    `select e.id,e.post,e.user,e.stage from sources s join events e on s.source=e.id join posts p on p.id=e.post join events child on child.id=s.event where s.event=? and child.redacted=0 and e.redacted=0 and p.hidden=0 and (p.private=0 or child.post=e.post)`,
    event,
  )
}
