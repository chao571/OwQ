// Extract only a leading handoff block or a standalone reference. Never inspect code samples.
export function parseHandoff(text, repo = '') {
  const clean = text.trim().replace(/\r\n?/g, '\n')
  const fenced = clean.match(/^```(?:markdown|md)?[ \t]*\n([\s\S]*?)\n```$/i)
  const lines = (fenced?.[1] ?? clean).split('\n')
  const fields = {}
  function bind(s) {
    const url = s.match(
      /^https:\/\/github\.com\/([\w-]+\/[\w.-]+)\/pull\/([1-9]\d{0,9})(?:\/files)?\/?(?:[?#].*)?$/i,
    )
    const number = url?.[2] || s.match(/^#?([1-9]\d{0,9})$/)?.[1]
    if (!number || !repo || (url && url[1].toLowerCase() !== repo.toLowerCase())) return false
    fields.pr = Number(number)
    return true
  }
  const link = (s) => {
    try {
      const u = new URL(s)
      return u.protocol === 'https:' && !u.username && !u.password && s.length <= 800
    } catch {
      return false
    }
  }
  if (lines.length === 1 && /^(#|https:\/\/)/i.test(lines[0]) && bind(lines[0]))
    return { ...fields, body: '' }
  if (lines.length === 1 && link(lines[0])) return { link: lines[0], body: '' }
  while (lines.length) {
    const m = lines[0].match(/^\s*(tools|prompt|link|pr)\s*[:：]\s*(.+?)\s*$/i)
    if (!m) break
    const key = m[1].toLowerCase(),
      value = m[2].trim()
    if (!value || fields[key]) break
    if (key === 'pr') {
      if (!bind(value)) break
    } else if (key === 'tools')
      fields.tools = value
        .split(/[,，、]/)
        .map((x) => x.trim())
        .filter(Boolean)
    else if (key === 'link' && !link(value)) break
    else fields[key] = value
    lines.shift()
  }
  if (!Object.keys(fields).length) return { body: text }
  return { ...fields, body: lines.join('\n').trim() }
}
export function contextForAI(p, base, en = false) {
  const files = (id) =>
    (p.files || [])
      .filter((f) => f.event === id)
      .map((f) => f.name)
      .join(', ')
  return [
    p.title,
    p.body !== p.title && p.body,
    p.terms && p.terms !== p.body && (en ? 'Criteria: ' : '验收：') + p.terms,
    p.repo && p.repo + ' · https://github.com/' + p.repo,
    ...(p.links || [p.link]),
    files(null),
    base && '#' + base.id + ' ' + base.body,
    ...(base?.links || [base?.link]),
    base && files(base.id),
    base?.pr &&
      'https://github.com/' +
        p.repo +
        '/pull/' +
        base.pr.number +
        ' ' +
        (base.pr.head?.ref || '') +
        ' ' +
        base.pr.sha,
    en
      ? 'No greetings, retrospective or methodology. Return only the delivery block. Optional headers, one per line: tools: / pr: #N / link: https://… / prompt:. Then briefly state changes and how you verified them.'
      : '不要客套，不写经验总结或工作方法。完成后只输出交付块。可选头部每项一行（tools: / pr: #编号 / link: https://… / prompt:），随后简述改动和验证结果。',
  ]
    .filter(Boolean)
    .join('\n')
}
