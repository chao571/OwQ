// Infer the document language once so an isolated title on a later line inherits it.
function primarilyChinese(text) {
  const prose = text
    .replace(/&nbsp;/g, ' ')
    .replace(/```[\s\S]*?```|~~~[\s\S]*?~~~|`[^`\n]*`|https?:\/\/\S+/gi, '')
  const han = prose.match(/\p{Script=Han}/gu)?.length || 0
  const kana = prose.match(/[ぁ-ヿ]/gu)?.length || 0
  const words = prose.match(/[a-z]+/gi)?.length || 0
  return (
    han >= 2 &&
    han >= words &&
    han > kana &&
    (!kana || /[的了我这们与和个为是吗请举说对给还想让在]/.test(prose))
  )
}
const markdown =
  /&nbsp;|(?<!`)(`+)(?!`).*?(?<!`)\1(?!`)|[Hh][Tt][Tt][Pp][Ss]?:\/\/[^\s<>]+|^\s*(?:(?:#{1,6}|[*>+-]|\d+[.)])\s+)+|\*\*|__|~~|[\[\]()|*_]|\s+$|\[\[OWQ\d+\]\]/
const commonNames =
  /\b(?:[A-Z]{2,}[\w.-]*|[a-zA-Z]+[A-Z][a-zA-Z0-9]*|[A-Za-z]+\d+[\w-]*|[A-Z][a-z]+(?: [A-Z][a-z]+)+|(?:Google|Gemini|ChatGPT|NovelAI|DeepSeek|OpenAI|GitHub|YouTube|iOS|macOS|Android|Notion|Figma|Adobe|Canva|Photoshop|Claude|Kimi|Grok|Qwen|Seedance|Telegram|Apple|Microsoft|Windows|Linux|Python|React|Rust|Java|Sora|Veo|Midjourney|Llama|Discord|Twitter|Cloudflare))\b/
const standard = new RegExp(markdown.source + '|' + commonNames.source, 'g')
// Keep matching in source order so Markdown and names use the same placeholder sequence.
const latin = /[A-Za-z][A-Za-z0-9]*(?:[ .'+&:/#-]+[A-Za-z0-9]+)*(?:\+\+|#)?/
const subtitle = /[～〜~][^～〜~\n]{1,96}[～〜~]/
const quoted = /[「『《【“][^」』》】”\n]{0,80}[ぁ-ヿA-Za-z][^」』》】”\n]{0,80}[」』》】”]/
// Bound the kanji beside kana at common Chinese sentence and name boundaries.
const kanji = /(?:(?![这们与和的了在个是对我给请说为及把将看喜欢叫比让从也很有])[一-龯々])/
const japanese = new RegExp(
  kanji.source + '{0,5}[ぁ-ヿ]+(?:' + kanji.source + '{1,4}[ぁ-ヿ]+)*' + kanji.source + '{0,3}',
)
const mixed = new RegExp(
  [
    markdown.source,
    quoted.source,
    latin.source + '(?:[ \\t]*' + subtitle.source + ')?',
    subtitle.source,
    japanese.source,
  ].join('|'),
  'g',
)

// 以行维护 Markdown 的边界。代码块与换行不进入翻译请求。
export function fragments(text) {
  const chinese = primarilyChinese(text)
  const slots = []
  const names = new Set()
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
    // A standalone name or identifier is ambiguous without sentence context.
    if (/^\s*[A-Za-z][\w.-]*\s*$/.test(line)) return { raw: line }
    const held = []
    const safe = line.replace(chinese ? mixed : standard, (v) => {
      if (chinese && v !== '&nbsp;' && /[A-Za-zぁ-ヿ]/.test(v) && !/^(?:https?:|\x60|\[\[OWQ)/i.test(v))
        names.add(v)
      return '[[OWQ' + (held.push(v) - 1) + ']]'
    })
    const plain = safe.replace(/\[\[OWQ\d+\]\]/g, '')
    if (!/\p{L}/u.test(plain)) return { raw: line }
    return { index: slots.push(safe) - 1, held }
  })
  return {
    slots,
    chinese,
    names,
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
