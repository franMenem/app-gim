const SHORT_DATE = new Intl.DateTimeFormat('es-AR', { weekday: 'short', day: 'numeric', month: 'short' })
const WEEKDAY = new Intl.DateTimeFormat('es-AR', { weekday: 'long' })
const DAY_MS = 24 * 60 * 60 * 1000

/** "lun 6 oct": fecha corta es-AR, en hora local y sin puntos. */
export function formatShortDate(value: string | Date): string {
  const parts = SHORT_DATE.formatToParts(typeof value === 'string' ? new Date(value) : value)
  const pick = (type: string) => (parts.find((p) => p.type === type)?.value ?? '').replace(/\./g, '')
  return `${pick('weekday')} ${pick('day')} ${pick('month')}`
}

/** "viernes": día de la semana completo en es-AR. */
export function formatWeekday(value: string | Date): string {
  return WEEKDAY.format(typeof value === 'string' ? new Date(value) : value)
}

/** Días calendario completos entre `iso` y `now` (hora local); nunca negativo. */
export function daysSince(iso: string, now: Date): number {
  const start = new Date(iso)
  const a = new Date(start.getFullYear(), start.getMonth(), start.getDate()).getTime()
  const b = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  return Math.max(0, Math.round((b - a) / DAY_MS))
}

/** "hoy", "ayer", "hace 5 días". */
export function formatDaysAgo(days: number): string {
  if (days === 0) return 'hoy'
  if (days === 1) return 'ayer'
  return `hace ${days} días`
}

/** Minutos enteros transcurridos desde `startedAt`; nunca negativo. */
export function minutesSince(startedAt: string, now: Date): number {
  return Math.max(0, Math.floor((now.getTime() - Date.parse(startedAt)) / 60000))
}

/** "1 ejercicio" / "24 ejercicios". */
export function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`
}

/** "20 s", "3 min", "1 min 30 s". */
export function formatRest(seconds: number): string {
  if (seconds < 60) return `${seconds} s`
  const minutes = Math.floor(seconds / 60)
  const rest = seconds % 60
  return rest === 0 ? `${minutes} min` : `${minutes} min ${rest} s`
}
