import { axisTicks, summarizeHistory, headline } from './history'
import type { SetLog } from './types'

const now = new Date('2026-10-20T12:00:00.000Z')
const DAY = 24 * 60 * 60 * 1000
function ago(days: number, hours = 0): string { return new Date(now.getTime() - days * DAY + hours * 3600_000).toISOString() }

let n = 0
function log(sessionId: string, setNumber: number, doneAt: string, extra: Partial<SetLog> = {}): SetLog {
  n += 1
  return {
    id: `l${n}`, sessionId, itemId: 'i1', exerciseName: 'Sentadilla', exerciseKey: 'sentadilla', setNumber, doneAt,
    createdAt: doneAt, updatedAt: doneAt, ...extra,
  }
}

test('sin series: historial vacío', () => {
  expect(summarizeHistory([], now)).toEqual({ last: undefined, monthAgo: undefined, sessions: [], points: [] })
})

test('historial: sesiones nuevas primero, con su fecha (la serie más temprana), peso más alto y series por número', () => {
  const logs = [
    log('a', 2, ago(14, 0.5), { weightKg: 77.5, reps: 5 }), log('a', 1, ago(14), { weightKg: 75, reps: 5 }),
    log('b', 1, ago(7), { weightKg: 80, reps: 5 }), log('b', 2, ago(7, 0.2), { weightKg: 70, reps: 8 }),
  ]
  const h = summarizeHistory(logs, now)
  expect(h.sessions.map((s) => s.sessionId)).toEqual(['b', 'a'])
  expect(h.sessions.map((s) => s.date)).toEqual([ago(7), ago(14)])
  expect(h.sessions.map((s) => s.topWeightKg)).toEqual([80, 77.5])
  expect(h.sessions[1].sets.map((s) => s.setNumber)).toEqual([1, 2])
  expect(h.last).toBe(h.sessions[0])
})

test('points: peso más alto por sesión, últimas 12 en orden cronológico', () => {
  const logs: SetLog[] = []
  for (let i = 0; i < 15; i++) logs.push(log(`s${i}`, 1, ago(150 - i * 7), { weightKg: 60 + i, reps: 5 }))
  const h = summarizeHistory(logs, now)
  expect(h.sessions).toHaveLength(15)
  expect(h.points).toHaveLength(12)
  expect(h.points.map((p) => p.value)).toEqual([63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 74])
  expect(h.points.every((p) => p.unit === 'kg')).toBe(true)
  expect(h.points[0].date).toBe(ago(150 - 3 * 7))
})

test('hace un mes: la sesión más cercana a 30 días atrás', () => {
  const logs = [
    log('hoy', 1, ago(2), { weightKg: 90, reps: 5 }), log('d20', 1, ago(20), { weightKg: 85, reps: 5 }),
    log('d28', 1, ago(28), { weightKg: 80, reps: 5 }), log('d34', 1, ago(34), { weightKg: 75, reps: 5 }),
    log('d60', 1, ago(60), { weightKg: 70, reps: 5 }),
  ]
  expect(summarizeHistory(logs, now).monthAgo?.sessionId).toBe('d28')
  const more = [...logs, log('d31', 1, ago(31), { weightKg: 78, reps: 5 })]
  expect(summarizeHistory(more, now).monthAgo?.sessionId).toBe('d31')
})

test('hace un mes: ninguna si no hay sesiones con al menos 15 días', () => {
  const logs = [log('hoy', 1, ago(1), { weightKg: 90, reps: 5 }), log('d10', 1, ago(10), { weightKg: 85, reps: 5 }),
    log('d14', 1, ago(14, 1), { weightKg: 85, reps: 5 })]
  expect(summarizeHistory(logs, now).monthAgo).toBeUndefined()
})

test('hace un mes: una sesión de exactamente 15 días ya cuenta, y si es la única es la elegida', () => {
  const h = summarizeHistory([log('d15', 1, ago(15), { weightKg: 85, reps: 5 }), log('hoy', 1, ago(1), { weightKg: 90, reps: 5 })], now)
  expect(h.monthAgo?.sessionId).toBe('d15')
})

test('hace un mes: la fecha de la sesión es la serie más temprana', () => {
  // Session 'x' started 29 days ago and its last set was 28.9 days ago; 'y' is from 40 days ago.
  const logs = [log('x', 2, ago(29, 2)), log('x', 1, ago(29)), log('y', 1, ago(40))]
  expect(summarizeHistory(logs, now).monthAgo?.sessionId).toBe('x')
})

test('sin peso registrado, points usa repeticiones', () => {
  const logs = [log('a', 1, ago(14), { reps: 8 }), log('a', 2, ago(14, 0.1), { reps: 10 }), log('b', 1, ago(7), { reps: 12 })]
  const h = summarizeHistory(logs, now)
  expect(h.sessions[0].topWeightKg).toBeUndefined()
  expect(h.points).toEqual([{ date: ago(14), value: 10, unit: 'reps' }, { date: ago(7), value: 12, unit: 'reps' }])
})

test('sin peso ni repeticiones, points usa segundos', () => {
  const logs = [log('a', 1, ago(14), { durationSeconds: 30 }), log('b', 1, ago(7), { durationSeconds: 45 })]
  expect(summarizeHistory(logs, now).points).toEqual([
    { date: ago(14), value: 30, unit: 's' }, { date: ago(7), value: 45, unit: 's' },
  ])
})

test('con peso en algunas sesiones, el gráfico queda en kg y omite las sesiones sin peso', () => {
  const logs = [log('a', 1, ago(14), { reps: 8 }), log('b', 1, ago(7), { weightKg: 20, reps: 8 })]
  expect(summarizeHistory(logs, now).points).toEqual([{ date: ago(7), value: 20, unit: 'kg' }])
})

describe('axisTicks', () => {
  test('con pasos finos, un rango muy chico usa pasos de 0,01 o 0,001; sin pedirlos, como siempre', () => {
    expect(axisTicks([1.015, 1.025], -6)).toEqual([1.01, 1.02, 1.03, 1.04])
    expect(axisTicks([1.018, 1.019], -6)).toEqual([1.017, 1.018, 1.019, 1.02])
    expect(axisTicks([1.015, 1.025])).toEqual([1, 1.1, 1.2, 1.3])
    expect(axisTicks([180, 212], -6)).toEqual(axisTicks([180, 212]))
    expect(axisTicks([250000, 310000], -6)).toEqual(axisTicks([250000, 310000]))
  })

  const NICE = [1, 2, 2.5, 5]
  const isNiceStep = (step: number) => NICE.some((m) => [0.1, 1, 10, 100].some((k) => Math.abs(step - m * k) < 1e-9))

  test('devuelve 4 marcas redondas, parejas, que contienen todos los valores', () => {
    const cases = [[70, 70, 72, 72, 75], [5, 6, 8], [72.5, 75], [100], [0, 0], [40, 42.5, 45, 47.5], [8, 10, 12, 10, 9], [180, 182.5, 185]]
    for (const values of cases) {
      const ticks = axisTicks(values)
      expect(ticks).toHaveLength(4)
      const step = ticks[1] - ticks[0]
      expect(isNiceStep(step)).toBe(true)
      expect(ticks[2] - ticks[1]).toBeCloseTo(step, 9)
      expect(ticks[3] - ticks[2]).toBeCloseTo(step, 9)
      expect(ticks[0]).toBeLessThanOrEqual(Math.min(...values))
      expect(ticks[3]).toBeGreaterThanOrEqual(Math.max(...values))
      expect(ticks[0] / step).toBeCloseTo(Math.round(ticks[0] / step), 9) // the first tick is a multiple of the step
    }
  })

  test('con los pesos del mockup da 65, 70, 75 y 80', () => {
    expect(axisTicks([70, 70, 72, 72, 75])).toEqual([65, 70, 75, 80])
  })

  test('los valores no negativos no generan marcas negativas', () => {
    expect(axisTicks([1, 1])[0]).toBeGreaterThanOrEqual(0)
    expect(axisTicks([0])[0]).toBeGreaterThanOrEqual(0)
  })

  test('un solo valor o todos iguales dejan el valor dentro del eje', () => {
    const ticks = axisTicks([70])
    expect(ticks[0]).toBeLessThan(70)
    expect(ticks[3]).toBeGreaterThan(70)
  })

  test('los decimales no arrastran errores de coma flotante', () => {
    for (const tick of axisTicks([72.5, 75, 77.5])) expect(tick).toBe(Math.round(tick * 1000) / 1000)
  })
})

describe('series sin valores', () => {
  const done = (setNumber: number, values: object = {}) => ({
    id: `l${setNumber}`, sessionId: 's', exerciseName: 'Ronda lunar', exerciseKey: 'ronda lunar', setNumber,
    doneAt: '2026-12-01T10:00:00.000Z', createdAt: '2026-12-01T10:00:00.000Z', updatedAt: '2026-12-01T10:00:00.000Z', ...values,
  })

  test('si ninguna de la sesión tiene valores dice "Hecho"; con alguna, como siempre', () => {
    expect(headline({ sessionId: 's', date: '2026-12-01T10:00:00.000Z', sets: [done(1), done(2)] })).toBe('Hecho')
    expect(headline({ sessionId: 's', date: '2026-12-01T10:00:00.000Z', sets: [done(1), done(2, { reps: 3 })] })).toBe('3 reps')
    expect(headline({ sessionId: 's', date: '2026-12-01T10:00:00.000Z', topWeightKg: 20, sets: [done(1), done(2, { weightKg: 20 })] })).toBe('20 kg')
  })
})
