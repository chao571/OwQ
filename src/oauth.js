import { read, write } from './common'

// File objects cannot be serialized into localStorage. Keep a single, short-lived
// handoff for this browser's single outstanding OAuth state cookie.
function transfer(completion, files) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('owq-login', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('draft')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const db = open.result
      const tx = db.transaction('draft', 'readwrite')
      const store = tx.objectStore('draft')
      let result
      if (files) {
        store.clear()
        store.put(files, completion)
      } else {
        const request = store.get(completion)
        request.onsuccess = () => {
          result = request.result
        }
        store.delete(completion)
      }
      tx.oncomplete = () => resolve(result)
      tx.onabort = () => reject(tx.error)
      db.close()
    }
  })
}
export async function remember(completion, returnTo, { files = [], ...action } = {}) {
  const pending = { completion, returnTo, action, count: files.length, expires: Date.now() + 600000 }
  const previous = read('owq:resume', null)
  if (files.length) await transfer(completion, files)
  else if (previous?.count) await transfer(previous.completion).catch(() => {})
  write('owq:resume', pending)
  if (read('owq:resume', null)?.completion !== completion) {
    if (files.length) await transfer(completion)
    throw Error('请允许本地存储以保存草稿 / Allow local storage to keep your draft')
  }
}
export async function restore() {
  const returned = location.hash.match(/^#owq-(auth|cancel)=([a-f0-9]{64})$/)
  const pending = read('owq:resume', null)
  const current = location.pathname + location.search
  if (returned) history.replaceState({}, '', current)
  if (!pending) return
  const match = returned && pending.completion === returned[2] && pending.returnTo === current
  if (!match && pending.expires > Date.now()) return
  write('owq:resume', null)
  const files = pending.count ? await transfer(pending.completion).catch(() => []) : []
  if (!match || pending.expires <= Date.now()) return
  return {
    ...pending.action,
    files: files || [],
    cancelled: returned[1] === 'cancel' || files?.length !== pending.count,
  }
}
