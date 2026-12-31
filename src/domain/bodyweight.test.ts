import { describe, expect, test, vi } from 'vitest'
import { exerciseNames, NO_NAMES } from './aliases'
import { bodyKgOn, bodyResolver, farWeight, isStale, rmLine, rmOf, type Body } from './bodyweight'
import { loadEffects, plannedLoad, formatPlannedKg, helpText } from './load'
import { prefillFor } from './prefill'
import { bestEstimate, estimatePoints, proposalFor } from './rm'
import type { BodyWeight, BodyweightExercise, ExerciseAlias, ExerciseMax, SetLog } from './types'

const at = '2026-10-01T12:00:00.000Z'
const stamp = { createdAt: at, updatedAt: at }
const weight = (day: string, kg: number): BodyWeight => ({ id: day, day, kg, ...stamp })
const mark = (name: string): BodyweightExercise => ({ id: name.toLowerCase(), exerciseName: name, ...stamp })
const max = (weightKg: number, extra: Partial<ExerciseMax> = {}): ExerciseMax => ({
  id: 'm1', exerciseName: 'Dominadas', exerciseKey: 'dominadas', weightKg, source: 'manual', setAt: '2026-12-01T15:00:00.000Z',
  countsBody: true, ...stamp, ...extra,
})
const set = (weightKg: number | undefined, reps: number, doneAt = '2026-12-20T15:00:00.000Z'): SetLog => ({
  id: `${doneAt}-${weightKg}-${reps}`, sessionId: doneAt, exerciseName: 'Dominadas', exerciseKey: 'dominadas', setNumber: 1,
  ...(weightKg === undefined ? {} : { weightKg }), reps, doneAt, ...stamp,
})
const NOW = new Date(2026, 11, 29, 12)
/** The body data of a flagged exercise, with these weights. */
const bodyOf = (...weights: BodyWeight[]): Body => bodyResolver(weights, [mark('Dominadas')], NO_NAMES, NOW)('Dominadas').body as Body
const at80 = bodyOf(weight('2026-11-01', 80))

describe('peso de un día', () => {
  const weights = [weight('2026-12-10', 80), weight('2026-12-20', 90)]

  test('el último hasta ese día; si no hay anterior, el primero posterior; sin pesos, nada', () => {
    expect(bodyKgOn(weights, '2026-12-15')).toBe(80)
    expect(bodyKgOn(weights, '2026-12-20')).toBe(90)
    expect(bodyKgOn(weights, '2026-12-01')).toBe(80)
    expect(bodyKgOn([], '2026-12-15')).toBeUndefined()
  })

  test('el día es el del teléfono: a las 22:00 del 27 cuenta el peso del 27 aunque en UTC ya sea 28', () => {
    vi.stubEnv('TZ', 'America/Argentina/Buenos_Aires')
    const body = bodyOf(weight('2026-12-27', 80), weight('2026-12-28', 90))
    expect(new Date(2026, 11, 27, 22).toISOString()).toBe('2026-12-28T01:00:00.000Z')
    expect(body.kgAt('2026-12-28T01:00:00.000Z')).toBe(80)
    expect(rmOf(max(30, { setAt: '2026-12-28T01:00:00.000Z' }), body).totalKg).toBe(110)
    vi.unstubAllEnvs()
  })
})

describe('qué ejercicios cuentan el cuerpo', () => {
  const alias = (from: string, to: string): ExerciseAlias => ({ id: from.toLowerCase(), fromName: from, toName: to, renamedAt: at, ...stamp })

  test('marcado y sin ningún peso: no hay cuerpo que contar', () => {
    const info = bodyResolver([], [mark('Dominadas')], NO_NAMES, NOW)('Dominadas')
    expect(info.marked).toBe(true)
    expect(info.body).toBeUndefined()
  })

  test('la marca vale para todos los nombres del grupo, con renombre o juntando', () => {
    const names = exerciseNames([alias('Dominadas', 'Pull up')])
    const resolve = bodyResolver([weight('2026-11-01', 80)], [mark('Dominadas')], names, NOW)
    expect(resolve('Pull up').marked).toBe(true)
    expect(resolve('Dominadas').marked).toBe(true)
    expect(bodyResolver([], [mark('Pull up')], names, NOW)('Dominadas').marked).toBe(true)
    // apart, each one keeps the flags of its own keys
    expect(bodyResolver([], [mark('Dominadas')], NO_NAMES, NOW)('Pull up').marked).toBe(false)
  })
})

describe('el RM', () => {
  test('con peso corporal, el total es el del día del RM y el lastre de hoy usa el peso actual', () => {
    const body = bodyOf(weight('2026-11-01', 80), weight('2026-12-15', 90))
    expect(rmOf(max(30), body)).toMatchObject({ totalKg: 110, addedKg: 20, base: { totalKg: 110, bodyKg: 90 } })
    expect(rmOf(max(30), bodyOf(weight('2026-11-01', 80), weight('2026-12-15', 75)))).toMatchObject({ addedKg: 35 })
  })

  test('si el total no llega al peso actual, dice cuánta ayuda falta', () => {
    const body = bodyOf(weight('2026-11-01', 80), weight('2026-12-15', 90))
    expect(rmOf(max(0), body)).toMatchObject({ addedKg: 0, missingKg: 10, totalKg: 80 })
  })

  test('un RM viejo (sin marca) se sigue leyendo como lastre', () => {
    expect(rmOf(max(30, { countsBody: undefined }), at80)).toMatchObject({ old: true, addedKg: 30, base: 30 })
  })

  test('sin contar el cuerpo, un RM de 0 es como no tener', () => {
    expect(rmOf(max(0), undefined).max).toBeUndefined()
    expect(rmOf(max(0, { countsBody: undefined }), at80).max).toBeUndefined()
    expect(rmOf(max(30), undefined)).toMatchObject({ addedKg: 30, base: 30, old: false })
  })

  test('la línea del total', () => {
    const rm = rmOf(max(30), bodyOf(weight('2026-11-01', 80), weight('2026-12-15', 90)))
    expect(rmLine(rm, '85%')).toMatch(/^85% de tu RM: 110 kg en total\. Tu último peso: 90 kg, del \d+ \w+\.$/)
    expect(rmLine(rm)).toMatch(/^RM: 110 kg en total\. Tu último peso: 90 kg, del \d+ \w+\.$/)
  })
})

describe('la carga con peso corporal', () => {
  const planned = (targetLoad: string, rm = max(30), body = at80) => plannedLoad(targetLoad, undefined, rmOf(rm, body).base)
  const prefill = (targetLoad: string, setNumber = 1, rm = max(30), body = at80) =>
    prefillFor('5', setNumber, [set(10, 5)], planned(targetLoad, rm, body)).weightKg

  test('85% de 110 con 80 kg son 12,5 kg de lastre; con 90 y 75 kg, 4 y 17,5', () => {
    expect(prefill('85%')).toBe(12.5)
    expect(prefill('85%', 1, max(30), bodyOf(weight('2026-11-01', 80), weight('2026-12-15', 90)))).toBe(4)
    expect(prefill('85%', 1, max(30), bodyOf(weight('2026-11-01', 80), weight('2026-12-15', 75)))).toBe(17.5)
  })

  test('cargado 180 y corregido a 80 da 12,5', () => {
    expect(prefill('85%', 1, max(30), bodyOf(weight('2026-11-01', 80)))).toBe(12.5)
    expect(prefill('85%', 1, max(30), bodyOf(weight('2026-11-01', 180)))).not.toBe(12.5)
  })

  test('cuando haría falta ayuda la casilla queda vacía, aunque la última vez tenga peso', () => {
    const load = planned('70%')
    expect(prefill('70%')).toBeUndefined()
    expect(load.state === 'ready' && formatPlannedKg(load)).toBe('Sin lastre')
    expect(load.state === 'ready' && helpText(load)).toBe('Necesitarías unos 3 kg de ayuda (banda o máquina)')
  })

  test('un resto exactamente 0 da casilla en 0 y ningún aviso', () => {
    const load = planned('80%', max(20))
    expect(prefill('80%', 1, max(20))).toBe(0)
    expect(load.state === 'ready' && [formatPlannedKg(load), helpText(load)]).toEqual(['Sin lastre', undefined])
  })

  test('rangos: el texto y la ayuda más grande', () => {
    const range = planned('70-85%')
    expect(range.state === 'ready' && [formatPlannedKg(range), helpText(range)]).toEqual(
      ['Sin lastre a 12,5 kg', 'Necesitarías hasta 3 kg de ayuda (banda o máquina)'])
    expect(prefill('70-85%')).toBeUndefined()
    const low = planned('60-70%')
    expect(low.state === 'ready' && [formatPlannedKg(low), helpText(low)]).toEqual(
      ['Sin lastre', 'Necesitarías hasta 15 kg de ayuda (banda o máquina)'])
  })

  test('el aviso de cambio de RM', () => {
    const before = rmOf(max(30, { countsBody: undefined }), at80).base
    const after = rmOf(max(30), at80).base
    expect(loadEffects(['85%'], undefined, before, after!)).toEqual(['Tu carga (85%) pasa de 25 a 12,5 kg.'])
    expect(loadEffects(['70%'], undefined, before, after!)).toEqual(['Tu carga (70%) pasa de 20 kg a sin lastre.'])
    expect(loadEffects(['85%'], undefined, rmOf(max(20), at80).base, after!)).toEqual(['Tu carga (85%) pasa de 5 a 12,5 kg.'])
    expect(loadEffects(['85%'], undefined, rmOf(max(0), at80).base, after!)).toEqual(['Tu carga (85%) pasa de sin lastre a 12,5 kg.'])
    expect(loadEffects(['70%'], undefined, undefined, after!)).toEqual(['Tu carga (70%) va a ser sin lastre.'])
  })

  test('sin contar el cuerpo todo es como antes', () => {
    expect(plannedLoad('85%', undefined, rmOf(max(30), undefined).base)).toEqual(plannedLoad('85%', undefined, 30))
  })
})

describe('estimar y proponer con peso corporal', () => {
  test('10 kg × 5 con 80 kg estima 25 de lastre y no 11,5', () => {
    expect(bestEstimate([set(10, 5)])!.kg).toBe(11.5)
    expect(bestEstimate([set(10, 5)], at80)).toMatchObject({ kg: 25, weightKg: 10, reps: 5 })
  })

  test('las series con 0 cuentan y las vacías no', () => {
    expect(bestEstimate([set(0, 5)], at80)!.kg).toBe(13)
    expect(bestEstimate([set(undefined, 5)], at80)).toBeUndefined()
    expect(bestEstimate([set(0, 5)])).toBeUndefined()
  })

  test('cada serie usa el peso de su día y el lastre propuesto, el de hoy', () => {
    const body = bodyOf(weight('2026-11-01', 80), weight('2026-12-15', 90))
    const current = max(30)
    const proposal = proposalFor([set(20, 5)], current, NOW, body)!
    expect([rmOf(current, body).addedKg, proposal.kg]).toEqual([20, 38])
  })

  test('no propone si el total no sube, si da negativo, si el número es el mismo o con un RM viejo', () => {
    expect(proposalFor([set(0, 5)], max(30), NOW, at80)).toBeUndefined()
    expect(proposalFor([set(0, 1)], undefined, NOW, bodyOf(weight('2026-12-01', 80), weight('2026-12-25', 100)))).toBeUndefined()
    // total 110.2 > 110 but the rounded added weight is still 30
    expect(proposalFor([set(30.2, 1)], max(30), NOW, at80)).toBeUndefined()
    expect(proposalFor([set(40, 5)], max(30, { countsBody: undefined }), NOW, at80)).toBeUndefined()
    // without a 1RM it is enough that it is not negative
    expect(proposalFor([set(0, 1)], undefined, NOW, at80)!.kg).toBe(0)
  })

  test('sin contar el cuerpo, un RM de 0 no frena la propuesta', () => {
    expect(proposalFor([set(10, 5)], max(0), NOW)!.kg).toBe(11.5)
  })

  test('los puntos del gráfico usan el peso de hoy y no bajan de 0', () => {
    const body = bodyOf(weight('2026-11-01', 80), weight('2026-12-25', 100))
    expect(estimatePoints([set(0, 1, '2026-12-10T15:00:00.000Z'), set(30, 1, '2026-12-20T15:00:00.000Z')], body).map((p) => p.value))
      .toEqual([0, 10])
  })
})

describe('de qué día es el peso', () => {
  test('con el peso de hoy dice "Hoy pesás"; con uno anterior, su fecha', () => {
    const today = rmOf(max(30), bodyOf(weight('2026-12-29', 80)))
    expect(rmLine(today)).toBe('RM: 110 kg en total. Hoy pesás 80 kg.')
    const old = rmOf(max(30), bodyOf(weight('2026-12-03', 80)))
    expect(rmLine(old)).toBe('RM: 110 kg en total. Tu último peso: 80 kg, del 3 dic.')
  })

  test('es viejo pasados los 30 días', () => {
    expect(isStale(weight('2026-11-29', 80), '2026-12-29')).toBe(false)
    expect(isStale(weight('2026-11-28', 80), '2026-12-29')).toBe(true)
  })

  test('avisa si difiere más de 10% del cargado más cercano en fecha', () => {
    const weights = [weight('2026-10-01', 60), weight('2026-12-20', 80)]
    expect(farWeight(weights, '2026-12-29', 88)).toBeUndefined()
    expect(farWeight(weights, '2026-12-29', 88.5)?.kg).toBe(80)
    expect(farWeight(weights, '2026-12-29', 71.5)?.kg).toBe(80)
    expect(farWeight(weights, '2026-10-05', 80)?.kg).toBe(60)
    expect(farWeight([], '2026-12-29', 200)).toBeUndefined()
  })
})

test('sin poder leer el perfil, un RM que cuenta el cuerpo no se sabe y uno de lastre se lee igual', () => {
  expect(rmOf(max(30), 'unknown')).toEqual({ max: max(30), old: false, unknown: true, base: 'unknown' })
  const plain = { ...max(30), countsBody: undefined }
  expect(rmOf(plain, 'unknown')).toMatchObject({ addedKg: 30, base: 30 })
})

describe('un porcentaje distinto en cada serie, con peso corporal', () => {
  const shown = (text: string, base = max(30), body = at80) => {
    const load = plannedLoad(text, undefined, rmOf(base, body).base)
    return load.state === 'ready' ? [formatPlannedKg(load), helpText(load)] : load.state
  }
  const boxes = (text: string, sets: number) => Array.from({ length: sets }, (_, i) =>
    prefillFor('5', i + 1, [set(20, 5)], plannedLoad(text, undefined, rmOf(max(30), at80).base)).weightKg)

  test('70/75/85%: texto, casillas y la ayuda de la serie más liviana; las de más repiten la última', () => {
    expect(shown('70/75/85%')).toEqual(['sin lastre · 3 kg · 12,5 kg', 'Necesitarías hasta 3 kg de ayuda (banda o máquina)'])
    expect(boxes('70/75/85%', 4)).toEqual([undefined, 3, 12.5, 12.5])
  })

  test('la ayuda sale de la serie más liviana aunque no sea la primera, y una serie de más también queda vacía', () => {
    expect(shown('85/70%')).toEqual(['12,5 kg · sin lastre', 'Necesitarías hasta 3 kg de ayuda (banda o máquina)'])
    expect(boxes('85/70%', 3)).toEqual([12.5, undefined, undefined])
  })

  test('todas sin lastre, y todas con lastre', () => {
    expect(shown('60/65%')).toEqual(['Sin lastre', 'Necesitarías hasta 15 kg de ayuda (banda o máquina)'])
    expect(shown('80/85%')).toEqual(['8 · 12,5 kg', undefined])
  })

  test('el aviso de cambio de RM con una lista', () => {
    const before = rmOf(max(30, { countsBody: undefined }), at80).base
    const after = rmOf(max(30), at80).base!
    expect(loadEffects(['70/85%'], undefined, before, after)).toEqual(['Tu carga (70/85%) pasa de 20/25 kg a sin lastre/12,5 kg.'])
    expect(loadEffects(['85/70%'], undefined, undefined, after)).toEqual(['Tu carga (85/70%) va a ser de 12,5 kg/sin lastre.'])
    expect(loadEffects(['80/85%'], undefined, before, after)).toEqual(['Tu carga (80/85%) pasa de 25 a 8/12,5 kg.'])
  })
})
