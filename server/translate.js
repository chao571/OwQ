import { languages } from '../shared/locales.js'
import { z } from 'zod'
import { check, hash, env } from './common.js'
import { visible, one, run, exec, all } from './store.js'
import { fragments } from '../shared/translation.js'
import { every, platform } from './platform.js'
export const cloudTranslation = env.GOOGLE_TRANSLATE_ENABLED === '1' && !!env.GOOGLE_TRANSLATE_API_KEY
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

// These triggers share the publisher's transaction. A rollback cannot leave a paid job behind.
function installQueue() {
  exec(`create table if not exists translation_jobs(
    id integer primary key autoincrement, target text unique, attempts integer default 0, due integer default 0);
    create index if not exists translation_due on translation_jobs(due,id);`)
  for (const [kind, table, field, condition] of [
    ['title', 'posts', 'title', 'new.private=0 and new.hidden=0'],
    ['post', 'posts', 'body', 'new.private=0 and new.hidden=0'],
    [
      'work',
      'events',
      'body',
      "new.kind='submit' and new.redacted=0 and exists(select 1 from posts where id=new.post and private=0 and hidden=0)",
    ],
    [
      'comment',
      'events',
      'body',
      "new.kind='comment' and new.redacted=0 and exists(select 1 from posts where id=new.post and private=0 and hidden=0)",
    ],
  ]) {
    const fields = table === 'posts' ? [field, 'private', 'hidden'] : [field, 'redacted']
    for (const op of ['insert', 'update']) {
      if (!cloudTranslation) {
        exec(`drop trigger if exists translate_${kind}_${op}`)
        continue
      }
      const changed = op === 'insert' ? '1' : fields.map((f) => `old.${f} is not new.${f}`).join(' or ')
      exec(`create trigger if not exists translate_${kind}_${op} after ${op} on ${table}
        when (${changed}) and ${condition} and length(new.${field})>0 begin
        delete from translation_jobs where target='${kind}:'||new.id;
        insert into translation_jobs(target) values('${kind}:'||new.id);
        end;`)
    }
  }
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
async function processJob({ id, target, attempts }) {
  const body = source(target, 0)
  let failed = false
  if (body) {
    const digest = hash(body)
    const parts = fragments(body)
    for (const lang of Object.keys(languages)) {
      const saved = cached(target, lang, digest)
      if (saved && [...parts.names].every((name) => saved.translated.includes(name))) continue
      if (source(target, 0) !== body) break
      try {
        const translated = await google(parts, lang)
        if (source(target, 0) !== body) break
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
          /^Google HTTP \d+$/.test(err.message) ? err.message : err.name,
        )
        if (/^Google HTTP (403|429)$/.test(err.message)) break
      }
    }
  }
  if (failed && attempts < 5)
    run(
      'update translation_jobs set attempts=attempts+1,due=? where id=?',
      Date.now() + 60000 * 4 ** attempts,
      id,
    )
  else run('delete from translation_jobs where id=?', id)
}
let running
async function drain() {
  for (let i = 0; i < 5; i++) {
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
        run('insert or ignore into translation_jobs(target) values(?)', key)
        break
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
  function read(key, lang, uid, text = source(key, uid)) {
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
    return row
      ? { source: text, translated: row.translated }
      : { pending: cloudTranslation && !!one('select 1 from translation_jobs where target=?', key) }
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
    return Object.fromEntries(entries.map(([key, text]) => [key, read(key, lang, null, text)]))
  }
}
