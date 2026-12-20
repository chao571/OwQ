// Markdown's rules for ** and * ignore Chinese punctuation: "的**城堡（Sky）**建筑" stays literal,
// because the closing ** sits between "）" and "建". These tokenizers accept emphasis that starts and
// ends on a non-space character, whatever is around it, and leave everything else to marked.
const strong = /^\*\*(?![\s*])([^\n]*?[^\s*])\*\*/
const em = /^\*(?![\s*])([^*\n]*?[^\s*])\*(?!\*)/
const cjk = /[\u3000-\u303f\u3400-\u9fff\uff00-\uffef]/
function near(src, match) {
  // Let marked handle code spans and escapes, which may contain literal stars.
  if (/[`\\]/.test(match[1])) return false
  return cjk.test(match[1].slice(0, 1) + match[1].slice(-1) + src.charAt(match[0].length))
}
export const cjkEmphasis = {
  extensions: [
    {
      name: 'cjkStrong',
      level: 'inline',
      start: (src) => src.indexOf('**'),
      tokenizer(src) {
        const m = strong.exec(src)
        if (m && near(src, m))
          return { type: 'strong', raw: m[0], text: m[1], tokens: this.lexer.inlineTokens(m[1]) }
      },
    },
    {
      name: 'cjkEm',
      level: 'inline',
      start: (src) => src.indexOf('*'),
      tokenizer(src) {
        const m = em.exec(src)
        if (m && near(src, m))
          return { type: 'em', raw: m[0], text: m[1], tokens: this.lexer.inlineTokens(m[1]) }
      },
    },
  ],
}
