export const WEEKDAYS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'] as const

/** "lun, mié, vie"; with no days, empty. 1 is Monday. */
export const weekdaysText = (days: readonly number[]): string => [...days].sort().map((day) => WEEKDAYS[day - 1].slice(0, 3)).join(', ')
