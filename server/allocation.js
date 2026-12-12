import { z } from 'zod'
import { check } from './common.js'

export function allocation(input, total) {
  const parts = z
    .array(
      z
        .object({
          id: z.number().int().positive(),
          cents: z.number().int().positive().max(10000000),
        })
        .strict(),
    )
    .min(1)
    .max(16)
    .parse(input)
    .sort((a, b) => a.id - b.id)
  check(new Set(parts.map((p) => p.id)).size === parts.length, 'Duplicate award')
  check(parts.reduce((sum, p) => sum + p.cents, 0) <= total, 'Over budget')
  return parts
}
export function awards(decision, total) {
  if (decision === 'cancel') return []
  if (/^accept-\d+$/.test(decision))
    return allocation([{ id: Number(decision.slice(7)), cents: total }], total)
  check(decision.startsWith('split-'))
  const parts = allocation(JSON.parse(decision.slice(6)), total)
  check(decision === 'split-' + JSON.stringify(parts))
  return parts
}
