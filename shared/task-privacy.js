import { connectCodePattern } from './ai-clients.js'
const pattern = connectCodePattern.source.slice(1, -1)
const code = new RegExp(pattern, 'i')
export const hasTaskCode = (text) => code.test(text)
export function maskTasks(text, revoke) {
  return text?.replace(new RegExp(pattern, 'ig'), (value) => {
    revoke(value.toUpperCase())
    return 'REDACTED'
  })
}
