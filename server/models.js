import { env, check, hash } from './common.js'
import { one, run, visible, activeSession } from './store.js'
import { z } from 'zod'
export const enabled = !!env.AI_KEY
const pending = new Map()
export async function generate(instruction, text) {
  check(enabled, 'AI unavailable', 503)
  const day = new Date().toISOString().slice(0, 10)
  const cap = Number(env.AI_DAILY_LIMIT || 100)
  check(
    cap > 0 &&
      run('insert into calls values(?,1) on conflict(day) do update set n=n+1 where n<?', day, cap)
        .changes,
    'Daily limit',
    429,
  )
  const url = (env.AI_BASE || 'https://api.openai.com/v1').replace(/\/$/, '') + '/chat/completions'
  const r = await fetch(url, {
    method: 'POST',
    headers: { authorization: 'Bearer ' + env.AI_KEY, 'content-type': 'application/json' },
    body: JSON.stringify({
      model: env.AI_MODEL || 'gpt-4o-mini',
      messages: [
        { role: 'system', content: instruction },
        { role: 'user', content: text },
      ],
      max_tokens: 4096,
    }),
    signal: AbortSignal.timeout(25000),
    redirect: 'error',
  })
  check(r.ok, 'AI unavailable', 502)
  return z
    .string()
    .trim()
    .min(1)
    .max(24000)
    .parse((await r.json()).choices?.[0]?.message.content)
}
export function ai(app, limit) {
  app.post('/api/polish', limit(8), async (req, res) => {
    const body = z.string().trim().min(2).max(8000).parse(req.body.body)
    const text = await generate(
      'Clarify this request as short actionable steps in its original language. Return only the revised text. No invented details.',
      body,
    )
    check(activeSession(req), 'Session expired', 401)
    res.json({ text: text.slice(0, 8000) })
  })
  app.post('/api/posts/:id/translate', limit(20), async (req, res) => {
    const { event, lang } = z
      .object({ event: z.number().int().positive().optional(), lang: z.enum(['zh', 'en']) })
      .parse(req.body)
    function source() {
      const p = visible(req.params.id, 0)
      check(p, 'Only public requests', 404)
      if (!event) return p.title + '\n\n' + p.body
      const e = one(
        "select body from events where id=? and post=? and kind='submit' and redacted=0",
        event,
        p.id,
      )
      check(e, 'Not found', 404)
      return e.body
    }
    const original = source(),
      key = hash(JSON.stringify([lang, original]))
    const cached = one('select value from translations where key=? and expires>?', key, Date.now())
    if (cached) return res.json({ text: cached.value })
    if (!pending.has(key))
      pending.set(
        key,
        generate(
          'Translate to ' +
            (lang === 'zh' ? 'Simplified Chinese' : 'English') +
            '. Preserve Markdown. Output only translation.',
          original,
        ).finally(() => pending.delete(key)),
      )
    const text = await pending.get(key)
    check(activeSession(req) && source() === original, 'Content changed', 409)
    run('insert or replace into translations values(?,?,?)', key, text, Date.now() + 30 * 86400000)
    res.json({ text })
  })
}
