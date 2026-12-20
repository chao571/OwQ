import { z } from 'zod'
import { normalized, check } from './common.js'
import { all, one, run, access } from './store.js'
import { fetchModels } from './model-feed.js'
const builtIn = {
  ChatGPT: [
    'GPT-6.3 Astra',
    'GPT-6.2 Astra Pro',
    'GPT-6.2 Astra',
    'GPT-6.2 Sol Pro',
    'GPT-6.2 Sol',
    'GPT Image 2.6 Sunburst',
    'GPT-5.4',
    'GPT-5.3 Instant',
    'GPT-5.2',
    'GPT-5.1',
    'GPT-5',
    'GPT-4.1',
    'GPT-4o',
    'o3',
    'o4-mini',
  ],
  Claude: [
    'Claude Fable 5.2',
    'Claude Mythos 5.2',
    'Claude Mythos 5',
    'Claude Mythos 5.1',
    'Claude Haiku 5.5',
    'Claude Sonnet 5.5',
    'Claude Opus 4.6',
    'Claude Sonnet 4.6',
    'Claude Opus 4.5',
    'Claude Sonnet 4.5',
    'Claude Haiku 4.5',
    'Claude Sonnet 4',
  ],
  Gemini: [
    'Nano Banana 3',
    'Gemini 4 Neon',
    'Gemini 4 Hydrogen',
    'Gemini 4 Carbon',
    'Gemini Omni 1.2 Flash',
    'Gemini Omni 1.1 Flash',
    'Gemini 3.1 Pro',
    'Gemini 3 Pro',
    'Gemini 3 Flash',
    'Gemini 2.5 Pro',
    'Gemini 2.5 Flash',
    'Gemini 3 Pro Image',
    'Gemini 2.5 Flash Image',
  ],
  DeepSeek: [
    'DeepSeek V4.1 Flash',
    'DeepSeek V4 Flash Vision Exp',
    'DeepSeek V4 Pro',
    'DeepSeek V4 Flash',
    'DeepSeek V3.2 Exp',
    'DeepSeek V3.2',
    'DeepSeek V3.1',
    'DeepSeek V3',
    'DeepSeek R1',
  ],
  Qwen: [
    'Qwen4 35B A3B',
    'Qwen4 Max',
    'Qwen Image 2.1 Turbo',
    'Qwen Image 2.1 Pro',
    'Qwen3.8 Max Prime',
    'Qwen3.8 Omni Flash',
    'Qwen3.5',
    'Qwen3 Max',
    'Qwen3 Coder',
    'Qwen3',
    'Qwen Image',
  ],
  Kimi: [
    'Kimi K3.1 Pro',
    'Kimi K3',
    'Kimi K2.7 Code',
    'Kimi K2.6',
    'Kimi K2.5',
    'Kimi K2 Thinking',
    'Kimi K2',
  ],
  Grok: [
    'Grok Imagine Video 1.5 Lite',
    'Grok 4.7',
    'Grok 4.6',
    'Grok Imagine Image 2.0',
    'Grok Imagine Video 1.5',
    'Grok 4.5',
    'Grok 4.1',
    'Grok 4',
    'Grok 3',
    'Grok Imagine',
  ],
  Llama: [
    'Llama 3.3 70B Instruct',
    'Llama 3.2 3B Instruct',
    'Llama 3.1 70B Instruct',
    'Llama 3.1 8B Instruct',
    'Llama 4 Maverick',
    'Llama 4 Scout',
    'Llama 3.3',
    'Llama 3.1',
  ],
  Midjourney: ['Midjourney V7', 'Midjourney V6.1', 'Niji 7', 'Niji 6'],
  'Stable Diffusion': [
    'Stable Diffusion 3.5 Large',
    'Stable Diffusion 3.5 Medium',
    'SDXL 1.0',
    'Stable Diffusion 1.5',
  ],
  FLUX: [
    'FLUX 3.1 Video',
    'FLUX 3.1 Image',
    'FLUX 3 Image Klein',
    'FLUX 3 Image',
    'FLUX 3 Video',
    'FLUX.2 Klein 4B',
    'FLUX.2 Pro',
    'FLUX.2 Flex',
    'FLUX.1 Kontext',
    'FLUX.1 Pro',
    'FLUX.1 Dev',
    'FLUX.1 Schnell',
  ],
  Sora: ['Sora 2 Pro', 'Sora 2', 'Sora 1'],
  Veo: ['Veo 3.1 Lite', 'Veo 3.1', 'Veo 3.1 Fast', 'Veo 3', 'Veo 2'],
  NovelAI: [
    'NovelAI Diffusion V4.5 Full',
    'NovelAI Diffusion V4.5 Curated',
    'NovelAI Diffusion V4 Full',
    'NovelAI Diffusion V3',
  ],
  Seedance: [
    'Seedance 2.5 Flash',
    'Seedance 2.0 Mini',
    'Seedance 2.5',
    'Seedance 2.0 Fast',
    'Seedance 2.0',
    'Seedance 1.5 Pro',
    'Seedance 1.0 Pro',
    'Seedance 1.0 Lite',
  ],
}
export const modelChoices = Object.keys(builtIn)
const cacheKey = 'model-feed-v1'
const cache = JSON.parse(one('select value from meta where key=?', cacheKey)?.value || '{}')
export const modelVariants = { ...builtIn }
function applyModels(recent) {
  for (const family of modelChoices)
    modelVariants[family] = [...new Set([...(recent[family] || []), ...builtIn[family]])]
}
applyModels(cache.recent || {})
let due = cache.next || 0
export async function refreshModels(request = fetch, now = Date.now()) {
  if (now < due) return
  due = now + 3600000
  const models = await fetchModels(request)
  const recent = {}
  for (const family of modelChoices) {
    recent[family] = [...new Set([...(models[family] || []), ...(cache.recent?.[family] || [])])].slice(
      0,
      24,
    )
  }
  const next = now + 86400000
  run('insert or replace into meta(key,value) values(?,?)', cacheKey, JSON.stringify({ recent, next }))
  cache.recent = recent
  applyModels(recent)
  due = next
}

export const knowledge = z
  .object({
    models: z
      .array(
        z
          .string()
          .max(40)
          .refine((name) =>
            modelChoices.some((family) => family === name || modelVariants[family].includes(name)),
          ),
      )
      .max(71)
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
  if (!sort) order = 'coalesce(p.last_contribution,p.created) desc,p.id desc'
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
