// Shared by the picker and the server. Only the server assigns the direction.
export const positive = ['❤️', '👍', '🔥', '💯']
export const negative = ['👎', '😞', '😡', '💔']
const reactionLimit = 3
const groupLimit = 2
export function directionFor(emoji) {
  return positive.includes(emoji) ? 1 : negative.includes(emoji) ? -1 : 0
}

// Replacing the last use of a symbol frees its slot in the same operation.
export function canReact(counts, previous, next) {
  if (!next || counts.some((item) => item.symbol === next)) return true
  const remaining = counts.filter(({ symbol, count }) => symbol !== previous || count > 1)
  const same = remaining.filter(({ symbol }) => directionFor(symbol) === directionFor(next))
  return remaining.length < reactionLimit && same.length < groupLimit
}

// Keep historical votes intact. Prioritize the viewer's own chip so it can be withdrawn.
export function visibleReactions(counts, reaction) {
  const ordered = [...counts].sort(
    (a, b) => Number(b.symbol === reaction) - Number(a.symbol === reaction) || b.count - a.count,
  )
  const result = []
  for (const item of ordered) {
    if (canReact(result, null, item.symbol)) result.push(item)
    if (result.length === reactionLimit) break
  }
  if (result.length === counts.length) return counts
  return result
}
