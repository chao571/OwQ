// Times are interpreted in the visitor's local timezone.
export function resolveTheme(preference, schedule, now = new Date()) {
  if (preference === 'dark' || preference === 'light') return preference
  if (!schedule?.enabled) return 'light'
  const clock = now.toTimeString().slice(0, 5)
  const { start, end } = schedule
  const night = start < end ? clock >= start && clock < end : clock >= start || clock < end
  return night ? 'dark' : 'light'
}
