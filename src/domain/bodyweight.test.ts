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

describe('weight on a given day', () => {
  const weights = [weight('2026-12-10', 80), weight('2026-12-20', 90)]

  test('the last one up to that day; with no earlier one, the first later one; with no weights, nothing', () => {
    expect(bodyKgOn(weights, '2026-12-15')).toBe(80)
    expect(bodyKgOn(weights, '2026-12-20')).toBe(90)
    expect(bodyKgOn(weights, '2026-12-01')).toBe(80)
    expect(bodyKgOn([], '2026-12-15')).toBeUndefined()
  })

  test("the day is the phone's: at 22:00 on the 27th the weight from the 27th counts even though it is already the 28th in UTC", () => {
    vi.stubEnv('TZ', 'America/Argentina/Buenos_Aires')
    const body = bodyOf(weight('2026-12-27', 80), weight('2026-12-28', 90))
    expect(new Date(2026, 11, 27, 22).toISOString()).toBe('2026-12-28T01:00:00.000Z')
    expect(body.kgAt('2026-12-28T01:00:00.000Z')).toBe(80)
    expect(rmOf(max(30, { setAt: '2026-12-28T01:00:00.000Z' }), body).totalKg).toBe(110)
    vi.unstubAllEnvs()
  })
})

describe('which exercises count bodyweight', () => {
  const alias = (from: string, to: string): ExerciseAlias => ({ id: from.toLowerCase(), fromName: from, toName: to, renamedAt: at, ...stamp })

  test('flagged and with no weight at all: there is no bodyweight to count', () => {
    const info = bodyResolver([], [mark('Dominadas')], NO_NAMES, NOW)('Dominadas')
    expect(info.marked).toBe(true)
    expect(info.body).toBeUndefined()
  })

  test('the flag applies to every name in the group, whether renamed or merged', () => {
    const names = exerciseNames([alias('Dominadas', 'Pull up')])
    const resolve = bodyResolver([weight('2026-11-01', 80)], [mark('Dominadas')], names, NOW)
    expect(resolve('Pull up').marked).toBe(true)
    expect(resolve('Dominadas').marked).toBe(true)
    expect(bodyResolver([], [mark('Pull up')], names, NOW)('Dominadas').marked).toBe(true)
    // apart, each one keeps the flags of its own keys
    expect(bodyResolver([], [mark('Dominadas')], NO_NAMES, NOW)('Pull up').marked).toBe(false)
  })
})

describe('the 1RM', () => {
  test("with bodyweight, the total is the one from the day of the 1RM and today's added weight uses the current weight", () => {
    const body = bodyOf(weight('2026-11-01', 80), weight('2026-12-15', 90))
    expect(rmOf(max(30), body)).toMatchObject({ totalKg: 110, addedKg: 20, base: { totalKg: 110, bodyKg: 90 } })
    expect(rmOf(max(30), bodyOf(weight('2026-11-01', 80), weight('2026-12-15', 75)))).toMatchObject({ addedKg: 35 })
  })

  test('if the total does not reach the current weight, says how much assistance is needed', () => {
    const body = bodyOf(weight('2026-11-01', 80), weight('2026-12-15', 90))
    expect(rmOf(max(0), body)).toMatchObject({ addedKg: 0, missingKg: 10, totalKg: 80 })
  })

  test('an old 1RM (without the flag) is still read as added weight', () => {
    expect(rmOf(max(30, { countsBody: undefined }), at80)).toMatchObject({ old: true, addedKg: 30, base: 30 })
  })

  test('without counting bodyweight, a 1RM of 0 is the same as having none', () => {
    expect(rmOf(max(0), undefined).max).toBeUndefined()
    expect(rmOf(max(0, { countsBody: undefined }), at80).max).toBeUndefined()
    expect(rmOf(max(30), undefined)).toMatchObject({ addedKg: 30, base: 30, old: false })
  })

  test('the total line', () => {
    const rm = rmOf(max(30), bodyOf(weight('2026-11-01', 80), weight('2026-12-15', 90)))
    expect(rmLine(rm, '85%')).toMatch(/^85% de tu RM: 110 kg en total\. Tu último peso: 90 kg, del \d+ \w+\.$/)
    expect(rmLine(rm)).toMatch(/^RM: 110 kg en total\. Tu último peso: 90 kg, del \d+ \w+\.$/)
  })
})

describe('load with bodyweight', () => {
  const planned = (targetLoad: string, rm = max(30), body = at80) => plannedLoad(targetLoad, undefined, rmOf(rm, body).base)
  const prefill = (targetLoad: string, setNumber = 1, rm = max(30), body = at80) =>
    prefillFor('5', setNumber, [set(10, 5)], planned(targetLoad, rm, body)).weightKg

  test('85% of 110 at 80 kg is 12.5 kg of added weight; at 90 and 75 kg, 4 and 17.5', () => {
    expect(prefill('85%')).toBe(12.5)
    expect(prefill('85%', 1, max(30), bodyOf(weight('2026-11-01', 80), weight('2026-12-15', 90)))).toBe(4)
    expect(prefill('85%', 1, max(30), bodyOf(weight('2026-11-01', 80), weight('2026-12-15', 75)))).toBe(17.5)
  })

  test('a weight entered as 180 and corrected to 80 gives 12.5', () => {
    expect(prefill('85%', 1, max(30), bodyOf(weight('2026-11-01', 80)))).toBe(12.5)
    expect(prefill('85%', 1, max(30), bodyOf(weight('2026-11-01', 180)))).not.toBe(12.5)
  })

  test('when assistance would be needed the input is left empty, even if the last time has a weight', () => {
    const load = planned('70%')
    expect(prefill('70%')).toBeUndefined()
    expect(load.state === 'ready' && formatPlannedKg(load)).toBe('Sin lastre')
    expect(load.state === 'ready' && helpText(load)).toBe('Necesitarías unos 3 kg de ayuda (banda o máquina)')
  })

  test('a remainder of exactly 0 gives 0 in the input and no notice', () => {
    const load = planned('80%', max(20))
    expect(prefill('80%', 1, max(20))).toBe(0)
    expect(load.state === 'ready' && [formatPlannedKg(load), helpText(load)]).toEqual(['Sin lastre', undefined])
  })

  test('ranges: the text and the larger assistance', () => {
    const range = planned('70-85%')
    expect(range.state === 'ready' && [formatPlannedKg(range), helpText(range)]).toEqual(
      ['Sin lastre a 12,5 kg', 'Necesitarías hasta 3 kg de ayuda (banda o máquina)'])
    expect(prefill('70-85%')).toBeUndefined()
    const low = planned('60-70%')
    expect(low.state === 'ready' && [formatPlannedKg(low), helpText(low)]).toEqual(
      ['Sin lastre', 'Necesitarías hasta 15 kg de ayuda (banda o máquina)'])
  })

  test('the 1RM change notice', () => {
    const before = rmOf(max(30, { countsBody: undefined }), at80).base
    const after = rmOf(max(30), at80).base
    expect(loadEffects(['85%'], undefined, before, after!)).toEqual(['Tu carga (85%) pasa de 25 a 12,5 kg.'])
    expect(loadEffects(['70%'], undefined, before, after!)).toEqual(['Tu carga (70%) pasa de 20 kg a sin lastre.'])
    expect(loadEffects(['85%'], undefined, rmOf(max(20), at80).base, after!)).toEqual(['Tu carga (85%) pasa de 5 a 12,5 kg.'])
    expect(loadEffects(['85%'], undefined, rmOf(max(0), at80).base, after!)).toEqual(['Tu carga (85%) pasa de sin lastre a 12,5 kg.'])
    expect(loadEffects(['70%'], undefined, undefined, after!)).toEqual(['Tu carga (70%) va a ser sin lastre.'])
  })

  test('without counting bodyweight everything is as before', () => {
    expect(plannedLoad('85%', undefined, rmOf(max(30), undefined).base)).toEqual(plannedLoad('85%', undefined, 30))
  })
})

describe('estimating and proposing with bodyweight', () => {
  test('10 kg × 5 at 80 kg estimates 25 of added weight and not 11.5', () => {
    expect(bestEstimate([set(10, 5)])!.kg).toBe(11.5)
    expect(bestEstimate([set(10, 5)], at80)).toMatchObject({ kg: 25, weightKg: 10, reps: 5 })
  })

  test('sets with 0 count and empty ones do not', () => {
    expect(bestEstimate([set(0, 5)], at80)!.kg).toBe(13)
    expect(bestEstimate([set(undefined, 5)], at80)).toBeUndefined()
    expect(bestEstimate([set(0, 5)])).toBeUndefined()
  })

  test("each set uses the weight from its day and the proposed added weight uses today's", () => {
    const body = bodyOf(weight('2026-11-01', 80), weight('2026-12-15', 90))
    const current = max(30)
    const proposal = proposalFor([set(20, 5)], current, NOW, body)!
    expect([rmOf(current, body).addedKg, proposal.kg]).toEqual([20, 38])
  })

  test('makes no proposal if the total does not go up, if it comes out negative, if the number is the same or with an old 1RM', () => {
    expect(proposalFor([set(0, 5)], max(30), NOW, at80)).toBeUndefined()
    expect(proposalFor([set(0, 1)], undefined, NOW, bodyOf(weight('2026-12-01', 80), weight('2026-12-25', 100)))).toBeUndefined()
    // total 110.2 > 110 but the rounded added weight is still 30
    expect(proposalFor([set(30.2, 1)], max(30), NOW, at80)).toBeUndefined()
    expect(proposalFor([set(40, 5)], max(30, { countsBody: undefined }), NOW, at80)).toBeUndefined()
    // without a 1RM it is enough that it is not negative
    expect(proposalFor([set(0, 1)], undefined, NOW, at80)!.kg).toBe(0)
  })

  test('without counting bodyweight, a 1RM of 0 does not stop the proposal', () => {
    expect(proposalFor([set(10, 5)], max(0), NOW)!.kg).toBe(11.5)
  })

  test("the chart points use today's weight and do not go below 0", () => {
    const body = bodyOf(weight('2026-11-01', 80), weight('2026-12-25', 100))
    expect(estimatePoints([set(0, 1, '2026-12-10T15:00:00.000Z'), set(30, 1, '2026-12-20T15:00:00.000Z')], body).map((p) => p.value))
      .toEqual([0, 10])
  })
})

describe('which day the weight is from', () => {
  test('with today\'s weight it says "Hoy pesás"; with an earlier one, its date', () => {
    const today = rmOf(max(30), bodyOf(weight('2026-12-29', 80)))
    expect(rmLine(today)).toBe('RM: 110 kg en total. Hoy pesás 80 kg.')
    const old = rmOf(max(30), bodyOf(weight('2026-12-03', 80)))
    expect(rmLine(old)).toBe('RM: 110 kg en total. Tu último peso: 80 kg, del 3 dic.')
  })

  test('the weight is stale after 30 days', () => {
    expect(isStale(weight('2026-11-29', 80), '2026-12-29')).toBe(false)
    expect(isStale(weight('2026-11-28', 80), '2026-12-29')).toBe(true)
  })

  test('warns if it differs by more than 10% from the entered weight closest in date', () => {
    const weights = [weight('2026-10-01', 60), weight('2026-12-20', 80)]
    expect(farWeight(weights, '2026-12-29', 88)).toBeUndefined()
    expect(farWeight(weights, '2026-12-29', 88.5)?.kg).toBe(80)
    expect(farWeight(weights, '2026-12-29', 71.5)?.kg).toBe(80)
    expect(farWeight(weights, '2026-10-05', 80)?.kg).toBe(60)
    expect(farWeight([], '2026-12-29', 200)).toBeUndefined()
  })
})

test('when the profile cannot be read, a 1RM that counts bodyweight is unknown and an added-weight one reads the same', () => {
  expect(rmOf(max(30), 'unknown')).toEqual({ max: max(30), old: false, unknown: true, base: 'unknown' })
  const plain = { ...max(30), countsBody: undefined }
  expect(rmOf(plain, 'unknown')).toMatchObject({ addedKg: 30, base: 30 })
})

describe('a different percentage in each set, with bodyweight', () => {
  const shown = (text: string, base = max(30), body = at80) => {
    const load = plannedLoad(text, undefined, rmOf(base, body).base)
    return load.state === 'ready' ? [formatPlannedKg(load), helpText(load)] : load.state
  }
  const boxes = (text: string, sets: number) => Array.from({ length: sets }, (_, i) =>
    prefillFor('5', i + 1, [set(20, 5)], plannedLoad(text, undefined, rmOf(max(30), at80).base)).weightKg)

  test('70/75/85%: text, inputs and the assistance for the lightest set; extra sets repeat the last one', () => {
    expect(shown('70/75/85%')).toEqual(['sin lastre · 3 kg · 12,5 kg', 'Necesitarías hasta 3 kg de ayuda (banda o máquina)'])
    expect(boxes('70/75/85%', 4)).toEqual([undefined, 3, 12.5, 12.5])
  })

  test('the assistance comes from the lightest set even if it is not the first, and an extra set is also left empty', () => {
    expect(shown('85/70%')).toEqual(['12,5 kg · sin lastre', 'Necesitarías hasta 3 kg de ayuda (banda o máquina)'])
    expect(boxes('85/70%', 3)).toEqual([12.5, undefined, undefined])
  })

  test('all without added weight, and all with added weight', () => {
    expect(shown('60/65%')).toEqual(['Sin lastre', 'Necesitarías hasta 15 kg de ayuda (banda o máquina)'])
    expect(shown('80/85%')).toEqual(['8 · 12,5 kg', undefined])
  })

  test('the 1RM change notice with a list', () => {
    const before = rmOf(max(30, { countsBody: undefined }), at80).base
    const after = rmOf(max(30), at80).base!
    expect(loadEffects(['70/85%'], undefined, before, after)).toEqual(['Tu carga (70/85%) pasa de 20/25 kg a sin lastre/12,5 kg.'])
    expect(loadEffects(['85/70%'], undefined, undefined, after)).toEqual(['Tu carga (85/70%) va a ser de 12,5 kg/sin lastre.'])
    expect(loadEffects(['80/85%'], undefined, before, after)).toEqual(['Tu carga (80/85%) pasa de 25 a 8/12,5 kg.'])
  })
})
