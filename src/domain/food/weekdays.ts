export const WEEKDAYS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'] as const

/** "lun, mié, vie"; sin días, vacío. 1 es lunes. */
export const weekdaysText = (days: readonly number[]): string => [...days].sort().map((day) => WEEKDAYS[day - 1].slice(0, 3)).join(', ')
