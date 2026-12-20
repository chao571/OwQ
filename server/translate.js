import { demoCopy } from '../shared/demo-copy.js'
import { languages } from '../shared/locales.js'
import { z } from 'zod'
import { check, hash, env } from './common.js'
import { visible, one, run, exec, all } from './store.js'
import { fragments } from '../shared/translation.js'
import { every, platform } from './platform.js'
const googleOn = env.GOOGLE_TRANSLATE_ENABLED === '1' && !!env.GOOGLE_TRANSLATE_API_KEY
// Cloudflare Workers AI, used when Google is off or its quota is used up. It has no Traditional
// Chinese, so that language waits for Google.
const backupModel = '@cf/meta/m2m100-1.2b'
const backupCodes = { en: 'en', zh: 'zh', ja: 'ja', ko: 'ko', es: 'es', fr: 'fr' }
const backup = () => platform?.ai || null
export const cloudTranslation = googleOn || !!backup()
async function google({ slots, restore, chinese }, lang) {
  check(slots.length <= 512, 'Too many lines', 413)
  const result = []
  for (let i = 0; i < slots.length; i += 100) {
    const q = slots.slice(i, i + 100)
    const res = await fetch('https://translation.googleapis.com/language/translate/v2', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': env.GOOGLE_TRANSLATE_API_KEY.trim(),
      },
      body: JSON.stringify({
        q,
        source: chinese && !lang.startsWith('zh') ? 'zh-CN' : undefined,
        format: 'text',
        target: languages[lang].tag,
      }),
    })
    if (!res.ok) {
      // Google says why in its body (API off, key restricted, billing); log that, never the key.
      const why = await res
        .json()
        .then((b) =>
          [b.error?.status, b.error?.errors?.[0]?.reason, b.error?.message].filter(Boolean).join(' '),
        )
        .catch(() => '')
      console.warn('Google refused translation', res.status, why.slice(0, 300))
      throw new Error('Google HTTP ' + res.status)
    }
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

async function workersAI({ slots, restore, chinese }, lang) {
  check(slots.length <= 512, 'Too many lines', 413)
  const target = backupCodes[lang]
  check(target, 'No backup for ' + lang, 501)
  const source = chinese ? 'zh' : 'en'
  // The model does not keep [[OWQn]] markers, so only the words between them are sent; names,
  // links and Markdown stay exactly as written.
  const run = async (text) => {
    const out = await backup().run(backupModel, { text, source_lang: source, target_lang: target })
    check(
      typeof out?.translated_text === 'string' && out.translated_text.trim(),
      'Translation incomplete',
      502,
    )
    return out.translated_text
  }
  const result = []
  for (const slot of slots) {
    const pieces = slot.split(/(\[\[OWQ\d+\]\])/)
    const done = await Promise.all(
      pieces.map(async (piece) => {
        if (/^\[\[OWQ\d+\]\]$/.test(piece) || !/\p{L}/u.test(piece)) return piece
        const lead = piece.match(/^\s*/)[0]
        const trail = piece.match(/\s*$/)[0]
        return lead + (await run(piece.trim())) + trail
      }),
    )
    result.push(done.join(''))
  }
  try {
    return restore(result)
  } catch {
    check(false, 'Formatting changed / 译文格式校验失败', 502)
  }
}
// Google first; when it is off or out of quota, Workers AI where it covers the language.
async function translateText(parts, lang) {
  let refused
  if (googleOn && Date.now() >= pausedUntil)
    try {
      return { text: await google(parts, lang), via: 'google' }
    } catch (err) {
      if (!/^Google HTTP (403|429)$/.test(err.message)) throw err
      pausedUntil = Date.now() + 3600000
      refused = err
    }
  if (backup() && backupCodes[lang]) return { text: await workersAI(parts, lang), via: 'workers-ai' }
  throw refused || new Error('No translation service')
}

// Translations are made on demand: a job is one text in one language, queued when someone reads
// that text in that language. The old triggers queued every text in every language.
function installQueue() {
  exec(`create table if not exists translation_jobs(
    id integer primary key autoincrement, target text unique, attempts integer default 0, due integer default 0);
    create index if not exists translation_due on translation_jobs(due,id);`)
  for (const kind of ['title', 'post', 'work', 'comment'])
    for (const op of ['insert', 'update']) exec(`drop trigger if exists translate_${kind}_${op}`)
  run("delete from translation_jobs where target not like '%|%'")
}
// The language a text is already written in, so it is never sent to Google for that language.
function written(text) {
  if (fragments(text).chinese) return 'zh'
  if (/^[\x00-\x7F\s]*$/.test(text)) return 'en'
  return null
}
function source(key, uid) {
  const [kind, id] = key.split(':')
  if (kind === 'title' || kind === 'post') {
    const p = visible(+id, uid)
    return kind === 'title' ? p?.title : p?.body
  }
  const e = one(
    'select post,body from events where kind=? and redacted=0 and id=?',
    kind === 'work' ? 'submit' : 'comment',
    +id,
  )
  return e && visible(e.post, uid) ? e.body : undefined
}
function cached(key, lang, digest) {
  return one(
    'select translated from translations where target_key=? and lang=? and text_hash=?',
    key,
    lang,
    digest,
  )
}
// Google refused for quota: wait an hour before asking again, so nothing is retried in a loop.
let pausedUntil = 0
async function processJob({ id, target: job, attempts }) {
  const [target, lang] = job.split('|')
  const body = source(target, 0)
  let failed = false
  if (body && Object.hasOwn(languages, lang) && written(body) !== lang) {
    const digest = hash(body)
    const parts = fragments(body)
    const saved = cached(target, lang, digest)
    if (!saved || ![...parts.names].every((name) => saved.translated.includes(name)))
      try {
        const { text: translated, via } = await translateText(parts, lang)
        // One line per paid call, so the daily character count can be traced.
        console.log('Translated', via, target, lang, parts.slots.join('').length, 'chars')
        if (source(target, 0) === body)
          run(
            'insert or replace into translations values(?,?,?,?,?)',
            target,
            lang,
            digest,
            translated,
            Date.now(),
          )
      } catch (err) {
        failed = true
        console.warn(
          'Translation deferred',
          lang,
          /^Google HTTP \d+$/.test(err.message) ? err.message : String(err.message).slice(0, 160),
        )
      }
  }
  if (failed && attempts < 5)
    run(
      'update translation_jobs set attempts=attempts+1,due=? where id=?',
      Math.max(Date.now() + 60000 * 4 ** attempts, backup() ? 0 : pausedUntil),
      id,
    )
  else run('delete from translation_jobs where id=?', id)
}
let running
async function drain() {
  for (let i = 0; i < 5; i++) {
    if (Date.now() < pausedUntil && !backup()) break
    const job = one('select * from translation_jobs where due<=? order by due,id limit 1', Date.now())
    if (!job) break
    await processJob(job)
  }
}
function kick() {
  if (!running)
    running = drain()
      .catch((e) => console.warn('Translation queue', e.name))
      .finally(() => {
        running = null
      })
  return running
}

const targetKey = z.string().regex(/^(title|post|work|comment):[1-9]\d{0,14}$/)
const language = z.enum(Object.keys(languages))
export function translate(app, limit) {
  installQueue()
  // One-time repair: only replace translations that actually lost a protected name.
  if (cloudTranslation && !one("select 1 from meta where key='mixed-names-v1'")) {
    for (const { target_key: key } of all('select distinct target_key from translations')) {
      const body = source(key, 0)
      if (!body || !/[A-Za-zぁ-ヿ]/.test(body) || !/[一-龯]/.test(body)) continue
      const { names } = fragments(body)
      if (!names.size) continue
      const digest = hash(body)
      for (const { translated } of all(
        'select translated from translations where target_key=? and text_hash=?',
        key,
        digest,
      )) {
        if ([...names].every((v) => translated.includes(v))) continue
        // Drop it; the next reader in that language queues a fresh one.
        run('delete from translations where target_key=? and translated=?', key, translated)
      }
    }
    run("insert or ignore into meta values('mixed-names-v1','1')")
  }
  if (cloudTranslation) {
    if (platform) platform.translate = kick
    else
      app.use((req, res, next) => {
        if (req.method === 'POST') res.once('finish', kick)
        next()
      })
    if (!platform) every(30000, kick)
  }
  function read(key, lang, uid, text, demo = false) {
    const [kind, id] = key.split(':')
    if (text === undefined) {
      if (kind === 'title' || kind === 'post') {
        const post = visible(+id, uid)
        demo = post?.demo
        text = kind === 'title' ? post?.title : post?.body
      } else text = source(key, uid)
    }
    if (demo && (kind === 'title' || kind === 'post')) {
      const translated = demoCopy(kind === 'title' ? 'title' : 'body', text, lang)
      if (translated) return { source: text, translated }
    }
    if (text == null) return null
    const row = cached(key, lang, hash(text))
    // Older translations used to send empty paragraph markers to Google.
    if (row && text.includes('&nbsp;')) {
      const lines = text.split('\n')
      const translated = row.translated.split('\n')
      if (lines.length !== translated.length) return { source: text, translated: text }
      return {
        source: text,
        translated: translated
          .map((line, i) => (/^(?:\s|&nbsp;)+$/.test(lines[i]) ? lines[i] : line))
          .join('\n'),
      }
    }
    if (row) return { source: text, translated: row.translated }
    // Already in this language: nothing to translate.
    if (written(text) === lang) return { source: text, translated: text }
    if (!cloudTranslation || !text.trim()) return { pending: false }
    // Node starts it at once; on Cloudflare the worker starts it after this request.
    if (
      run('insert or ignore into translation_jobs(target) values(?)', key + '|' + lang).changes &&
      !platform
    )
      setImmediate(kick)
    return { pending: true }
  }
  app.get('/api/translations', (req, res) => {
    const lang = language.parse(req.query.lang)
    const keys = z.array(targetKey).min(1).max(25).parse(z.string().parse(req.query.keys).split(','))
    res.json(Object.fromEntries([...new Set(keys)].map((k) => [k, read(k, lang, req.uid)])))
  })
  // Older clients can still read a result, but never initiate an upstream request.
  app.post('/api/translate', limit(12), (req, res) => {
    const { target_key, lang } = z
      .object({ target_key: targetKey, lang: language })
      .strict()
      .parse(req.body)
    const row = read(target_key, lang, req.uid)
    check(row, 'Not found', 404)
    check(row.translated != null, 'Translation pending / 暂无译文', 404)
    res.json({ translated: row.translated })
  })
  // Use only the already-authorized detail fields. Never accept client-supplied
  // text or target IDs for this shortcut.
  return (lang, post, events) => {
    if (!lang || !Object.hasOwn(languages, lang)) return undefined
    const entries = [
      ['title:' + post.id, post.title],
      ['post:' + post.id, post.body],
    ]
    for (const e of events) {
      if (entries.length >= 25) break
      if (!e.redacted && (e.kind === 'submit' || e.kind === 'comment'))
        entries.push([(e.kind === 'submit' ? 'work:' : 'comment:') + e.id, e.body])
    }
    return Object.fromEntries(entries.map(([key, text]) => [key, read(key, lang, null, text, post.demo)]))
  }
}
