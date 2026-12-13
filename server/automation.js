import { generate, enabled } from './models.js'
import { one, run, visible } from './store.js'
export function queueTags(id) {
  if (enabled)
    run(
      "insert or ignore into tag_queue select id from posts where id=? and private=0 and hidden=0 and tags=''",
      id,
    )
}
let working = false
async function next() {
  if (working) return
  const job = one('select post from tag_queue limit 1')
  if (!job) return
  working = true
  const p = visible(job.post, 0)
  try {
    if (!p || p.tags) return
    const answer = await generate(
      'Return only 1-3 short topical tags in the original language, comma-separated. No hashtags.',
      p.title + '\n' + p.body,
    )
    const tags = [
      ...new Set(
        answer
          .split(/[,，\n]/)
          .map((t) => t.trim())
          .filter((t) => /^[\p{L}\p{N} .+#-]{1,22}$/u.test(t)),
      ),
    ].slice(0, 3)
    if (tags.length)
      run(
        "update posts set tags=? where id=? and hidden=0 and private=0 and tags='' and title=? and body=?",
        tags.join(','),
        p.id,
        p.title,
        p.body,
      )
  } finally {
    run('delete from tag_queue where post=?', job.post)
    working = false
    const current = visible(job.post, 0)
    if (p && current && (current.title !== p.title || current.body !== p.body)) queueTags(job.post)
  }
}
if (enabled) setInterval(() => next().catch(() => console.warn('Tag suggestion skipped')), 1500).unref()
