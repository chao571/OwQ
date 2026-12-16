// Shared by the picker and the server. Only the server assigns the direction.
export const positive = ['❤️', '👍', '🔥', '💯']
export const negative = ['👎', '😞', '😡', '💔']
export function directionFor(emoji) {
  return positive.includes(emoji) ? 1 : negative.includes(emoji) ? -1 : 0
}
