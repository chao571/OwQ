// Shared by the picker and the server. Only the server assigns the direction.
// Three kinds in all: two to agree, one to disagree. Older reactions show as 👍 or 👎.
export const positive = ['❤️', '👍']
export const negative = ['👎']
export function directionFor(emoji) {
  return positive.includes(emoji) ? 1 : negative.includes(emoji) ? -1 : 0
}

// Replacing the last vote for a symbol frees its slot in the same operation.
export function canReactToWork(counts, previous, next) {
  if (!next || counts.some((item) => item.symbol === next)) return true
  const direction = directionFor(next)
  return (
    counts.filter(
      ({ symbol, count }) => directionFor(symbol) === direction && (symbol !== previous || count > 1),
    ).length < 2
  )
}
