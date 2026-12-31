import { describe, expect, test } from 'vitest'
import { exerciseNames, NO_NAMES } from './aliases'
import {
  formatDistance, formatDuration, formatPace, lastRunNamed, paceSeconds, preloadFor, preselectedItem, readRun, runSummary,
  runTotals, setValuesForRun, weekText, weekTotals, type RunText,
} from './run'
import type { Run } from './types'

const run = (fields: Partial<Run> = {}): Run => ({
  id: 'r', createdAt: '2026-12-01T10:00:00.000Z', updatedAt: '2026-12-01T10:00:00.000Z', day: '2026-12-01', name: 'Ronda lunar', ...fields,
})
const each = (distanceMeters?: number, durationSeconds?: number) => ({
  ...(distanceMeters !== undefined ? { distanceMeters } : {}), ...(durationSeconds !== undefined ? { durationSeconds } : {}),
})
const times = <T,>(n: number, value: T) => Array.from({ length: n }, () => value)
const NONE = { meters: '', min: '', sec: '' }
const text = (fields: Partial<RunText> = {}): RunText => ({ kind: 'continuous', km: '', min: '', sec: '', count: 1, each: NONE, rows: null, rest: '', ...fields })
const renamed = exerciseNames([{
  id: 'ronda lunar', fromName: 'Ronda lunar', toName: 'Ronda solar', renamedAt: '2026-12-10T00:00:00.000Z',
  createdAt: '2026-12-10T00:00:00.000Z', updatedAt: '2026-12-10T00:00:00.000Z',
}])

describe('totales y ritmo', () => {
  test('seguida: lo que haya', () => {
    expect(runTotals(run({ distanceMeters: 5000 }))).toEqual({ distanceMeters: 5000 })
    expect(runTotals(run({ distanceMeters: 5000, durationSeconds: 1880 }))).toEqual({ distanceMeters: 5000, durationSeconds: 1880 })
  })

  test('pasadas: el total solo si todas lo tienen, sin las pausas', () => {
    expect(runTotals(run({ intervals: times(6, each(400, 105)), restSeconds: 90 }))).toEqual({ distanceMeters: 2400, durationSeconds: 630 })
    expect(runTotals(run({ intervals: [each(400, 105), each(undefined, 100)] }))).toEqual({ durationSeconds: 205 })
    expect(runTotals(run({ intervals: [each(400, 105), each(400)] }))).toEqual({ distanceMeters: 800 })
  })

  test('el ritmo necesita distancia y tiempo, y redondea al segundo sin escribir nunca 60', () => {
    expect(paceSeconds(5000, 1880)).toBe(376)
    expect(paceSeconds(5000, undefined)).toBeUndefined()
    expect(paceSeconds(undefined, 100)).toBeUndefined()
    expect(formatPace(paceSeconds(1000, 299.6 as number)!)).toBe('5:00 /km')
    expect(formatPace(376)).toBe('6:16 /km')
  })

  test.each([[400, '400 m'], [999, '999 m'], [1000, '1 km'], [2010, '2,01 km'], [5200, '5,2 km'], [5255, '5,255 km']])('%i m se escribe %s', (meters, shown) => {
    expect(formatDistance(meters)).toBe(shown)
  })

  test.each([[5, '0:05'], [1880, '31:20'], [3725, '1:02:05']])('%i s se escribe %s', (seconds, shown) => {
    expect(formatDuration(seconds)).toBe(shown)
  })
})

describe('resumen', () => {
  test.each([
    [run({ distanceMeters: 5000, durationSeconds: 1880 }), '5 km · 31:20 · 6:16 /km'],
    [run({ distanceMeters: 5000 }), '5 km'],
    [run({ durationSeconds: 1880 }), '31:20'],
    [run({ intervals: times(6, each(400, 105)) }), '6 × 400 m · 10:30 · 4:23 /km'],
    [run({ intervals: [...times(5, each(400, 110)), each(600, 110)] }), '6 pasadas · 2,6 km · 11:00 · 4:14 /km'],
    [run({ intervals: times(8, each(undefined, 20)) }), '8 pasadas · 2:40'],
    [run({ intervals: [...times(7, each(200, 20)), each(undefined, 20)] }), '8 pasadas · 2:40'],
    [run({ intervals: times(8, each(200)).map((x, i) => (i === 0 ? each(undefined, 20) : x)) }), '8 pasadas'],
    [run({ intervals: times(6, each(400)) }), '6 × 400 m'],
    [run({ intervals: [each(400)] }), '1 × 400 m'],
  ])('%#', (value, summary) => {
    expect(runSummary(value)).toBe(summary)
  })
})

describe('leer lo escrito', () => {
  test('seguida con coma o punto; "2,01" son 2010 m', () => {
    expect(readRun(text({ km: '2,01' }))).toEqual({ measures: { distanceMeters: 2010 } })
    expect(readRun(text({ km: '5.25', min: '31', sec: '20' }))).toEqual({ measures: { distanceMeters: 5250, durationSeconds: 1880 } })
    expect(readRun(text({ min: '90' }))).toEqual({ measures: { durationSeconds: 5400 } })
  })

  test.each([
    [text(), 'Poné la distancia o el tiempo.'],
    [text({ km: '0' }), 'La distancia y el tiempo tienen que ser mayores que 0.'],
    [text({ km: '0,0001' }), 'La distancia y el tiempo tienen que ser mayores que 0.'],
    [text({ sec: '0' }), 'La distancia y el tiempo tienen que ser mayores que 0.'],
    [text({ km: 'cinco' }), 'Escribí la distancia con números, por ejemplo 5,2.'],
    [text({ km: '99999999999' }), 'Escribí la distancia con números, por ejemplo 5,2.'],
    [text({ min: '1', sec: '60' }), 'Los segundos van de 0 a 59.'],
    [text({ min: '31,5' }), 'Escribí los minutos y los segundos con números enteros, por ejemplo 1 y 45.'],
    [text({ min: '1:45' }), 'Escribí los minutos y los segundos con números enteros, por ejemplo 1 y 45.'],
    [text({ sec: '4.5' }), 'Escribí los minutos y los segundos con números enteros, por ejemplo 1 y 45.'],
    [text({ sec: '-1' }), 'Escribí los minutos y los segundos con números enteros, por ejemplo 1 y 45.'],
    [text({ kind: 'intervals', each: { meters: '400', min: '1e1', sec: '' } }), 'Escribí los minutos y los segundos con números enteros, por ejemplo 1 y 45.'],
    [text({ km: '.' }), 'Escribí la distancia con números, por ejemplo 5,2.'],
    [text({ kind: 'intervals' }), 'Poné la distancia o el tiempo.'],
    [text({ kind: 'intervals', rows: [] }), 'Poné la distancia o el tiempo.'],
    [text({ kind: 'intervals', rows: [{ ...NONE, meters: '400' }, NONE] }), 'Poné la distancia o el tiempo.'],
    [text({ kind: 'intervals', each: { ...NONE, meters: '1.000' } }), 'Escribí los metros sin puntos ni comas, por ejemplo 400.'],
    [text({ kind: 'intervals', each: { ...NONE, meters: '1,5' } }), 'Escribí los metros sin puntos ni comas, por ejemplo 400.'],
    [text({ kind: 'intervals', each: { ...NONE, meters: '0' } }), 'La distancia y el tiempo tienen que ser mayores que 0.'],
    [text({ kind: 'intervals', each: { ...NONE, meters: '400' }, rest: '1,5' }), 'La pausa va en segundos enteros.'],
  ])('%#: %s', (written, error) => {
    expect(readRun(written)).toEqual({ error })
  })

  test('km sin el cero adelante', () => {
    expect(readRun(text({ km: ',5' }))).toEqual({ measures: { distanceMeters: 500 } })
    expect(readRun(text({ km: ' .5 ' }))).toEqual({ measures: { distanceMeters: 500 } })
  })

  test('pasadas en resumen: todas iguales; la pausa 0 vale', () => {
    expect(readRun(text({ kind: 'intervals', count: 3, each: { meters: '400', min: '1', sec: '45' }, rest: '0', km: '9' })))
      .toEqual({ measures: { intervals: times(3, each(400, 105)), restSeconds: 0 } })
  })

  test('una por una: cada fila es la única fuente', () => {
    const rows = [{ meters: '400', min: '', sec: '' }, { meters: '', min: '1', sec: '' }]
    expect(readRun(text({ kind: 'intervals', count: 9, each: { ...NONE, meters: '1' }, rows })))
      .toEqual({ measures: { intervals: [{ distanceMeters: 400 }, { durationSeconds: 60 }] } })
  })
})

describe('semana (de lunes a domingo)', () => {
  const runs = [
    run({ day: '2026-12-28', distanceMeters: 5000 }), // Monday
    run({ day: '2027-01-03', distanceMeters: 2400 }), // Sunday, already in the following year
    run({ day: '2026-12-27', distanceMeters: 10_000 }), // previous Sunday
    run({ day: '2027-01-04', distanceMeters: 1000 }),
  ]

  test('suma solo la semana pedida y la anterior', () => {
    expect(weekTotals(runs, '2026-12-30')).toEqual({ current: { count: 2, distanceMeters: 7400 }, previous: { count: 1, distanceMeters: 10_000 } })
  })

  test('sin kilómetros dice las salidas', () => {
    expect(weekText({ count: 2, distanceMeters: 7400 })).toBe('7,4 km')
    expect(weekText({ count: 3, distanceMeters: 0 })).toBe('3 salidas')
    expect(weekText({ count: 1, distanceMeters: 0 })).toBe('1 salida')
    expect(weekText({ count: 1, distanceMeters: 400 })).toBe('400 m')
  })
})

describe('precarga', () => {
  const runs = [
    run({ id: 'a', day: '2026-12-01', intervals: times(6, each(400, 105)), restSeconds: 90 }),
    run({ id: 'b', day: '2026-12-05', intervals: times(8, each(200)), restSeconds: 60 }),
    run({ id: 'c', day: '2026-12-05', createdAt: '2026-12-06T10:00:00.000Z', intervals: times(5, each(300, 60)) }),
    run({ id: 'd', day: '2026-12-20', name: 'Otra', distanceMeters: 5000 }),
  ]

  test('de la última con ese nombre, sin distancia ni tiempo', () => {
    expect(lastRunNamed(runs, 'ronda  LUNAR', NO_NAMES)?.id).toBe('c')
    expect(preloadFor(runs, 'Ronda lunar', NO_NAMES)).toEqual({ kind: 'intervals', count: 5, rest: '' })
    expect(preloadFor(runs.slice(0, 2), 'Ronda lunar', NO_NAMES)).toEqual({ kind: 'intervals', count: 8, rest: '60' })
    expect(preloadFor(runs, 'Otra', NO_NAMES)).toEqual({ kind: 'continuous', count: 1, rest: '' })
  })

  test('sin historial: seguida, una pasada y sin pausa', () => {
    expect(preloadFor(runs, 'Nueva', NO_NAMES)).toEqual({ kind: 'continuous', count: 1, rest: '' })
  })

  test('con el nombre cambiado sigue encontrando las carreras', () => {
    expect(lastRunNamed(runs, 'Ronda solar', renamed)?.id).toBe('c')
    expect(preloadFor(runs, 'Ronda solar', renamed)).toEqual({ kind: 'intervals', count: 5, rest: '' })
  })
})

describe('ejercicio preseleccionado', () => {
  const item = (id: string, name: string, block = 'Principal') => ({ id, name, block })
  const runs = [run(), run({ name: 'Cuesta' })]

  test('solo si hay un único ejercicio con carreras', () => {
    expect(preselectedItem([item('1', 'Ronda lunar'), item('2', 'Remo')], runs, NO_NAMES)).toBe('1')
    expect(preselectedItem([item('1', 'Ronda lunar'), item('2', 'Cuesta')], runs, NO_NAMES)).toBeUndefined()
    expect(preselectedItem([item('2', 'Remo')], runs, NO_NAMES)).toBeUndefined()
    expect(preselectedItem([item('1', 'Ronda lunar')], [], NO_NAMES)).toBeUndefined()
  })

  test.each(['Entrada en calor', 'ENTRADA EN CALOR 2', 'Calentamiento'])('no cuenta el bloque "%s"', (block) => {
    expect(preselectedItem([item('1', 'Ronda lunar', block)], runs, NO_NAMES)).toBeUndefined()
    expect(preselectedItem([item('1', 'Cuesta', block), item('2', 'Ronda lunar')], runs, NO_NAMES)).toBe('2')
  })

  test('un nombre repetido en el día, también en la entrada en calor, no preselecciona nada', () => {
    const items = [item('1', 'Ronda lunar', 'Entrada en calor'), item('2', 'Ronda lunar')]
    expect(preselectedItem(items, runs, NO_NAMES)).toBeUndefined()
  })

  test('con el nombre cambiado', () => {
    expect(preselectedItem([item('1', 'Ronda solar')], [run()], renamed)).toBe('1')
  })
})

describe('valor de la serie', () => {
  test('una sola serie por tiempo recibe la duración total', () => {
    expect(setValuesForRun({ sets: 1, reps: '20 min' }, 630)).toEqual({ durationSeconds: 630 })
  })

  test.each([
    [{ sets: 1, reps: '20 min' }, undefined],
    [{ sets: 8, reps: '30 seg' }, 630],
    [{ sets: 1, reps: '6' }, 630],
  ] as const)('%#: sin valores', (item, total) => {
    expect(setValuesForRun(item, total)).toEqual({})
  })
})
