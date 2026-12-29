import { dayLabel, daysSince, defaultRoutineName, formatClock, formatDayMonth, formatDayMonthNumeric, formatDose, formatDateTime, formatDaysAgo, formatRest, formatShortDate, formatWeekday, minutesSince, plural, splitDayTitle } from './format'

test('la fecha corta se escribe como "mar 6 oct", sin puntos ni comas', () => {
  expect(formatShortDate(new Date(2026, 9, 6, 12))).toBe('mar 6 oct')
  expect(formatShortDate(new Date(2026, 8, 1, 12))).toBe('mar 1 sept')
})

test('fecha y hora de armado: "28 dic, 21:40", en hora local', () => {
  expect(formatDateTime(new Date(2026, 11, 28, 21, 40).toISOString())).toBe('28 dic, 21:40')
  expect(formatDateTime(new Date(2026, 9, 6, 0, 5))).toBe('6 oct, 00:05')
  expect(formatDateTime('cualquier cosa')).toBe('—')
})

test('el día de la semana sale completo', () => {
  expect(formatWeekday(new Date(2026, 9, 16, 12))).toBe('viernes')
})

test('daysSince cuenta días calendario en hora local', () => {
  const now = new Date(2026, 9, 21, 8, 0)
  expect(daysSince(new Date(2026, 9, 21, 0, 5).toISOString(), now)).toBe(0)
  expect(daysSince(new Date(2026, 9, 20, 23, 55).toISOString(), now)).toBe(1)
  expect(daysSince(new Date(2026, 9, 14, 12).toISOString(), now)).toBe(7)
  expect(daysSince(new Date(2026, 9, 22, 12).toISOString(), now)).toBe(0)
})

test('formatDaysAgo', () => {
  expect(formatDaysAgo(0)).toBe('hoy')
  expect(formatDaysAgo(1)).toBe('ayer')
  expect(formatDaysAgo(9)).toBe('hace 9 días')
})

test('minutesSince y plural', () => {
  expect(minutesSince('2026-10-21T10:00:00.000Z', new Date('2026-10-21T10:32:59.000Z'))).toBe(32)
  expect(minutesSince('2026-10-21T10:00:00.000Z', new Date('2026-10-21T09:00:00.000Z'))).toBe(0)
  expect(plural(1, 'ejercicio', 'ejercicios')).toBe('1 ejercicio')
  expect(plural(24, 'ejercicio', 'ejercicios')).toBe('24 ejercicios')
})

test('formatRest escribe segundos o minutos', () => {
  expect(formatRest(20)).toBe('20 s')
  expect(formatRest(60)).toBe('1 min')
  expect(formatRest(180)).toBe('3 min')
  expect(formatRest(90)).toBe('1 min 30 s')
})

test('la dosis de una sola serie muestra solo las repeticiones', () => {
  expect(formatDose(1, '60 seg c/zona')).toBe('60 seg c/zona')
  expect(formatDose(4, '5')).toBe('4 × 5')
  expect(formatDose(2, '8-10')).toBe('2 × 8-10')
})

test('el título del día se parte en el primer " · "', () => {
  expect(splitDayTitle('Gym A · Piernas (cuádriceps) + pecho')).toEqual({ head: 'Gym A', rest: 'Piernas (cuádriceps) + pecho' })
  expect(splitDayTitle('Movilidad 1 · Pie · cadera')).toEqual({ head: 'Movilidad 1', rest: 'Pie · cadera' })
  expect(splitDayTitle('Gym A')).toEqual({ head: 'Gym A' })
  expect(splitDayTitle(undefined)).toEqual({})
})

test('el nombre propuesto para una rutina sale del archivo, con espacios y mayúscula inicial', () => {
  expect(defaultRoutineName('rutina-demo.csv')).toBe('Rutina demo')
  expect(defaultRoutineName('mi_rutina_nueva.csv')).toBe('Mi rutina nueva')
  expect(defaultRoutineName('rutina-noviembre.csv')).toBe('Rutina noviembre')
  expect(defaultRoutineName('Rutina Fran.csv')).toBe('Rutina Fran')
  expect(defaultRoutineName('--rutina__x.csv')).toBe('Rutina x')
})

test('el reloj del descanso se escribe como m:ss', () => {
  expect(formatClock(107)).toBe('1:47')
  expect(formatClock(5)).toBe('0:05')
  expect(formatClock(180)).toBe('3:00')
  expect(formatClock(0)).toBe('0:00')
  expect(formatClock(-3)).toBe('0:00')
})

test('día y mes cortos para gráficos', () => {
  expect(formatDayMonth(new Date(2026, 8, 8, 12))).toBe('8 sept')
  expect(formatDayMonth(new Date(2026, 9, 6, 12))).toBe('6 oct')
  expect(formatDayMonthNumeric(new Date(2026, 8, 8, 12))).toBe('8/9')
  expect(formatDayMonthNumeric(new Date(2026, 9, 6, 12))).toBe('6/10')
})

test('una fecha inválida se escribe "—" en lugar de romper', () => {
  expect(formatShortDate('no es una fecha')).toBe('—')
  expect(formatShortDate(new Date(NaN))).toBe('—')
  expect(formatWeekday('')).toBe('—')
  expect(formatDayMonth('xx')).toBe('—')
  expect(formatDayMonthNumeric('xx')).toBe('—')
})

test('daysSince y minutesSince con fecha inválida dan 0', () => {
  expect(daysSince('xx', new Date(2026, 9, 21))).toBe(0)
  expect(minutesSince('xx', new Date(2026, 9, 21))).toBe(0)
})

test('dayLabel acorta los días de la semana y deja igual los demás nombres', () => {
  expect(['Lunes', 'Martes', 'Jueves', 'Viernes', 'Sábado', 'Domingo'].map(dayLabel)).toEqual(['Lu', 'Ma', 'Ju', 'Vi', 'Sá', 'Do'])
  expect(dayLabel('miércoles')).toBe('Mi')
  expect(dayLabel('Miercoles')).toBe('Mi')
  expect(dayLabel('  LUNES ')).toBe('Lu')
  expect(dayLabel('sabado')).toBe('Sá')
  expect(dayLabel('  Día   1 ')).toBe('Día 1')
  expect(dayLabel('Torso')).toBe('Torso')
  expect(dayLabel('Lunes A')).toBe('Lunes A')
})
