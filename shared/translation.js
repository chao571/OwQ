// 以行维护 Markdown 的边界。代码块与换行不进入翻译请求。
export function fragments(text) {
  const slots = []
  let fence
  const lines = text.split(/(\r?\n)/).map((line) => {
    if (fence) {
      if (new RegExp('^ {0,3}' + fence[0] + '{' + fence.length + ',}\\s*$').test(line)) fence = null
      return { raw: line }
    }
    const marker = line.match(/^ {0,3}(`{3,}|~{3,})/)
    if (marker) {
      fence = marker[1]
      return { raw: line }
    }
    if (/^(?: {4}|\t)/.test(line)) return { raw: line }
    const held = []
    const safe = line.replace(
      /(?<!`)(`+)(?!`).*?(?<!`)\1(?!`)|https?:\/\/[^\s<>]+|^\s*(?:(?:#{1,6}|[*>+-]|\d+[.)])\s+)+|\*\*|__|~~|[\[\]()|*_]|\s+$|\[\[OWQ\d+\]\]/gi,
      (v) => '[[OWQ' + (held.push(v) - 1) + ']]',
    )
    const plain = safe.replace(/\[\[OWQ\d+\]\]/g, '')
    if (!/\p{L}/u.test(plain)) return { raw: line }
    return { index: slots.push(safe) - 1, held }
  })
  return {
    slots,
    plain: slots.join(' ').replace(/\[\[OWQ\d+\]\]/g, ''),
    restore(result) {
      return lines
        .map(({ raw, index, held }) => {
          if (raw !== undefined) return raw
          const value = result[index]
          let i = 0
          if (typeof value !== 'string' || !value.trim()) throw Error('Empty translation')
          const out = value.replace(/\[\[OWQ(\d+)\]\]/g, (_, n) => {
            if (+n !== i || i >= held.length) throw Error('Invalid placeholder')
            return held[i++]
          })
          if (i !== held.length) throw Error('Missing placeholder')
          return out
        })
        .join('')
    },
  }
}
