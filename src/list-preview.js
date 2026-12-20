import { hasTaskCode } from '../shared/task-privacy.js'
// Plain text for a request card in the list: Markdown, pictures and addresses are dropped.
// Linked sites come back separately; private task links are left out.
export function listPreview(body, title = '') {
  let rest = String(body || '').trim()
  if (
    title &&
    rest.startsWith(title) &&
    (rest.length === title.length || /^\s/.test(rest.slice(title.length)) || /[。！？]$/.test(title))
  )
    rest = rest.slice(title.length).trim()
  const links = []
  const keep = (raw) => {
    try {
      const url = new URL(raw.replace(/[.,!?)]+$/, ''))
      if (/^https?:$/.test(url.protocol) && !hasTaskCode(raw)) links.push(url)
    } catch {}
  }
  const text = rest
    .replace(/&nbsp;/g, ' ')
    .replace(/```[\s\S]*?(```|$)/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\(([^)\s]+)[^)]*\)/g, (_, label, href) => {
      keep(href)
      return label && !/^https?:/i.test(label) ? label : ' '
    })
    .replace(/https?:\/\/[^\s<>"，。！？；、（）【】]+/gi, (raw) => {
      keep(raw)
      return ' '
    })
    .replace(/<[^>]+>/g, ' ')
    .replace(/^\s*\|?\s*:?-{3,}.*$/gm, ' ')
    .replace(/^\s{0,3}(#{1,6}|>|[-*+](\s+\[[ xX]\])?|\d+\.)\s+/gm, '')
    .replace(/(\*\*|__|~~|`)/g, '')
    .replace(/(^|\s)[*_](\S[^*_]*\S|\S)[*_](?=\s|$|[，。！？])/g, '$1$2')
    .replace(/\s*\|\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return { text, links }
}
