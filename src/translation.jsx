import { demoCopy } from '../shared/demo-copy.js'
import React, { useState, useEffect } from 'react'
import { Languages } from 'lucide-react'
import { api, useApp } from './common'

// Batch simultaneous lookups and share outstanding requests for the same
// viewer, revision and source. Pending translations remain eligible for retry.
const batches = new Map()
const pending = new Map()
// Match the public home lists' lifetime. Do not store private threads,
// pending jobs or errors. Require an exact source and viewer match.
const homeRows = new Map()
function read(target, lang, uid, revision, body) {
  const scope = JSON.stringify([lang, uid, revision])
  const key = JSON.stringify([scope, target])
  const existing = pending.get(key)
  if (existing?.body === body) return existing.promise
  let batch = batches.get(scope)
  if (!batch) {
    batch = new Map()
    batches.set(scope, batch)
    setTimeout(async () => {
      batches.delete(scope)
      const keys = [...batch.keys()]
      while (keys.length) {
        const group = keys.splice(0, 25)
        const rows = await api(
          'translations?lang=' + encodeURIComponent(lang) + '&keys=' + group.join(','),
        ).catch(() => ({}))
        for (const key of group) batch.get(key).resolve(rows[key])
      }
    }, 10)
  }
  if (!batch.has(target)) {
    let resolve
    const promise = new Promise((done) => {
      resolve = done
    })
    batch.set(target, { promise, resolve })
  }
  const promise = batch.get(target).promise
  pending.set(key, { body, promise })
  promise.finally(() => {
    if (pending.get(key)?.promise === promise) pending.delete(key)
  })
  return promise
}

function useTranslation(target, body, demo) {
  const { lang, home, prepared, revision } = useApp()
  const localized = demo && demoCopy(target.startsWith('title:') ? 'title' : 'body', body, lang)
  if (localized) body = null
  const uid = home.me?.id
  const key = JSON.stringify([uid, lang, target, revision])
  const onHome = location.pathname === '/' && /^(post|title):/.test(target)
  const [result, set] = useState(() => {
    const saved = onHome && homeRows.get(key)
    if (saved && saved.body === body && performance.now() < saved.until && saved.text)
      return { target, lang, body, uid, text: saved.text }
    const snapshot = prepared?.translations
    const row = snapshot?.rows?.[target]
    if (
      snapshot?.lang === lang &&
      snapshot.uid === uid &&
      row?.source === body &&
      row?.translated &&
      row.translated !== body
    )
      return { target, lang, body, uid, text: row.translated }
  })
  useEffect(() => {
    if (!body || !target) return
    if (result?.target === target && result.lang === lang && result.body === body && result.uid === uid)
      return
    const snapshot = prepared?.translations
    const ready = snapshot && snapshot.uid === uid && snapshot.lang === lang && snapshot.rows?.[target]
    if (ready?.source === body && ready.translated === body) return
    if (ready?.pending === false) {
      const [kind, id] = target.split(':')
      const original = prepared['posts/' + snapshot.post]
      const source =
        kind === 'title'
          ? original?.title
          : kind === 'post'
            ? original?.body
            : original?.events.find((e) => e.id === Number(id))?.body
      if (source === body && performance.now() < snapshot.until) return
    }
    const saved = onHome && homeRows.get(key)
    if (saved && saved.body === body && performance.now() < saved.until) {
      if (saved.text) set({ target, lang, body, uid, text: saved.text })
      return
    }
    let cancelled = false,
      timer
    async function load(attempt) {
      const row = await read(target, lang, uid, revision, body)
      if (cancelled) return
      if (onHome && (row?.pending === false || (row?.source === body && row.translated))) {
        if (homeRows.size >= 64) homeRows.delete(homeRows.keys().next().value)
        const text = row.translated === body ? null : row.translated
        homeRows.set(key, { body, text, until: performance.now() + 90000 })
      }
      if (row?.pending && attempt < 5) timer = setTimeout(() => load(attempt + 1), 1000 * 2 ** attempt)
      else if (row?.source === body && row.translated !== body)
        set({ target, lang, body, uid, text: row.translated })
    }
    // Avoid switching text while the card is changing size.
    if (prepared?.origin)
      timer = setTimeout(() => load(0), Math.max(0, 520 - (performance.now() - prepared.origin.ts)))
    else load(0)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [lang, body, target, uid])
  if (localized) return localized
  return result?.lang === lang && result.target === target && result.body === body && result.uid === uid
    ? result.text
    : null
}

export function TranslatedTitle({ post, title, demo }) {
  return useTranslation('title:' + post, title, demo) || title
}
export function Translation({ body, target, children, demo, preview = false }) {
  const { t } = useApp()
  const text = useTranslation(target, body, demo)
  const [original, toggle] = useState(false)
  useEffect(() => toggle(false), [text, target, body])
  if (preview || demo) return children(text || body)
  return (
    <>
      {text && (
        <button className="translate-action" type="button" onClick={() => toggle(!original)}>
          <Languages size={15} />
          {original ? t('翻译', 'Translate') : t('查看原文', 'Original')}
        </button>
      )}
      {children(text && !original ? text : body)}
    </>
  )
}
