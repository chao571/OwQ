import { languages } from '../shared/locales.js'
import { z } from 'zod'
import { check, hash, env } from './common.js'
import { visible, one, run, activeSession } from './store.js'
import { fragments } from '../shared/translation.js'
export const cloudTranslation = env.GOOGLE_TRANSLATE_ENABLED === '1' && !!env.GOOGLE_TRANSLATE_API_KEY
const pending = new Map()
async function google(body, lang) {
  const { slots, restore } = fragments(body)
  check(slots.length <= 512, 'Too many lines', 413)
  const result = []
  for (let i = 0; i < slots.length; i += 100) {
    const q = slots.slice(i, i + 100)
    const res = await fetch('https://translation.googleapis.com/language/translate/v2', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
      headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': env.GOOGLE_TRANSLATE_API_KEY },
      body: JSON.stringify({ q, format: 'text', target: languages[lang].tag }),
    })
    check(res.ok, 'Translation service unavailable / 翻译服务暂不可用', 502)
    const data = (await res.json()).data?.translations
    check(Array.isArray(data) && data.length === q.length, 'Translation incomplete', 502)
    result.push(...data.map((row) => row.translatedText))
  }
  try {
    return restore(result)
  } catch {
    check(false, 'Formatting changed / 译文格式校验失败', 502)
  }
}
export function translate(app, limit) {
  app.post('/api/translate', limit(12), async (req, res) => {
    const { target_key: key, lang } = z
      .object({
        target_key: z.string().regex(/^(post|work):[1-9]\d{0,14}$/),
        lang: z.enum(Object.keys(languages)),
      })
      .strict()
      .parse(req.body)
    const [kind, id] = key.split(':')
    const source = () => {
      check(activeSession(req), 'Sign in', 401)
      const e =
        kind === 'work'
          ? one("select post,body from events where kind='submit' and redacted=0 and id=?", +id)
          : null
      const post = visible(kind === 'post' ? +id : e?.post || 0, req.uid)
      check(post, 'Not found', 404)
      return e ? e.body : post.body
    }
    const body = source(),
      digest = hash(body)
    const cached = one(
      'select translated from translations where target_key=? and lang=? and text_hash=?',
      key,
      lang,
      digest,
    )
    if (cached) return res.json(cached)
    check(cloudTranslation, 'Translation disabled / 未启用云翻译', 503)
    const k = [key, lang, digest].join('/')
    if (!pending.has(k))
      pending.set(
        k,
        google(body, lang).finally(() => pending.delete(k)),
      )
    const translated = await pending.get(k)
    check(source() === body, 'Content changed', 409)
    run(
      'insert or replace into translations values(?,?,?,?,?)',
      key,
      lang,
      digest,
      translated,
      Date.now(),
    )
    res.json({ translated })
  })
}
