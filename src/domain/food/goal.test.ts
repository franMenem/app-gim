import { currentGoal, daySummary, GOAL_ERROR, GOAL_MAX, GOAL_MIN, GOAL_STEP, goalFor, parseGoal, stepGoal } from './goal'
import { entry, goal } from './testFixtures'

const TODAY = '2026-12-28'
const ate = (kcal: number, day = TODAY) => [entry({ day, grams: kcal, kcalPer100: 100 })]

describe('current goal', () => {
  const goals = [goal('2026-12-20', 2500), goal('2026-12-01', 2200), goal('2026-12-24')]

  it('each day uses the newest one on or before it', () => {
    expect(goalFor(goals, '2026-11-30')).toBeUndefined()
    expect(goalFor(goals, '2026-12-01')).toBe(2200)
    expect(goalFor(goals, '2026-12-19')).toBe(2200)
    expect(goalFor(goals, '2026-12-20')).toBe(2500)
    expect(goalFor(goals, '2026-12-23')).toBe(2500)
    expect(goalFor(goals, '2026-12-24')).toBeUndefined()
    expect(goalFor(goals, TODAY)).toBeUndefined()
  })

  it('tells "there never was one" apart from "set to no goal"', () => {
    expect(currentGoal([], TODAY)).toBeUndefined()
    expect(currentGoal(goals, '2026-11-30')).toBeUndefined()
    expect(currentGoal(goals, TODAY)).toEqual(goal('2026-12-24'))
  })

  it('accepts integers between 1,200 and 6,000', () => {
    expect([GOAL_MIN, GOAL_MAX, GOAL_STEP]).toEqual([1200, 6000, 50])
    expect(parseGoal('1.200')).toBe(1200)
    expect(parseGoal('6.000')).toBe(6000)
    expect(parseGoal('2200')).toBe(2200)
    for (const bad of ['1.199', '6.001', '2200,5', '', 'mucho']) expect(parseGoal(bad), bad).toBeUndefined()
    expect(GOAL_ERROR).toBe('Escribí un número entre 1.200 y 6.000. Menos de 1.200 necesita seguimiento de un profesional.')
  })
})

describe('day summary', () => {
  const goals = [goal('2026-12-01', 2200)]

  it('today below the goal', () => {
    expect(daySummary(ate(1171), goals, TODAY, TODAY)).toEqual({
      headline: '1.029 kcal te faltan', bar: 1171 / 2200, detail: 'Comiste 1.171 de 2.200' })
  })

  it('today at or above the goal: full bar', () => {
    expect(daySummary(ate(2200), goals, TODAY, TODAY)).toEqual({
      headline: '0 kcal te faltan', bar: 1, detail: 'Comiste 2.200 de 2.200' })
    expect(daySummary(ate(2320), goals, TODAY, TODAY)).toEqual({
      headline: '120 kcal sobre tu objetivo', bar: 1, detail: 'Comiste 2.320 de 2.200' })
  })

  it('today with nothing logged yet', () => {
    expect(daySummary([], goals, TODAY, TODAY)).toEqual({ headline: '2.200 kcal te faltan', bar: 0, detail: 'Comiste 0 de 2.200' })
  })

  it('today without a goal: there never was one, or it was removed', () => {
    expect(daySummary(ate(1171), [], TODAY, TODAY)).toEqual({
      headline: '1.171 kcal hoy', link: { lead: 'Todavía sin objetivo', label: 'Poner uno' } })
    expect(daySummary(ate(1171), [...goals, goal(TODAY)], TODAY, TODAY)).toEqual({
      headline: '1.171 kcal hoy', link: { label: 'Poner un objetivo' } })
  })

  it('another day, with and without a goal', () => {
    const day = '2026-12-27'
    expect(daySummary(ate(1950, day), goals, day, TODAY)).toEqual({
      headline: '1.950 kcal', bar: 1950 / 2200, detail: 'Tu objetivo era 2.200' })
    expect(daySummary(ate(2500, day), goals, day, TODAY).bar).toBe(1)
    expect(daySummary(ate(1950, day), [], day, TODAY)).toEqual({ headline: '1.950 kcal' })
  })

  it('another day with nothing logged', () => {
    expect(daySummary([], goals, '2026-12-27', TODAY)).toEqual({ headline: 'No anotaste nada' })
    expect(daySummary([], [], '2026-12-27', TODAY)).toEqual({ headline: 'No anotaste nada' })
  })
})

test('− and + on the goal: steps of 50 without passing the limits; disabled when there is nothing to step from', () => {
  expect([stepGoal('2.200', 1), stepGoal('2200', -1), stepGoal('2175', 1)]).toEqual(['2.250', '2.150', '2.225'])
  expect([stepGoal('1230', -1), stepGoal('5990', 1)]).toEqual(['1.200', '6.000'])
  // typed outside the limits: it moves toward them
  expect([stepGoal('900', 1), stepGoal('7000', -1)]).toEqual(['1.200', '6.000'])
  for (const [text, direction] of [['', 1], ['', -1], ['abc', 1], ['2200,5', -1], ['1200', -1], ['6000', 1]] as const)
    expect(stepGoal(text, direction)).toBeUndefined()
})

describe('a day with entries without calories', () => {
  const goals = [goal('2026-12-01', 2000)]

  it('with and without calories says "al menos", with no bar and no remaining amount', () => {
    expect(daySummary(ate(850), goals, TODAY, TODAY, 2)).toEqual(
      { headline: 'Al menos 850 kcal', detail: '2 sin calorías · Tu objetivo: 2.000' })
    expect(daySummary(ate(2500), goals, TODAY, TODAY, 1)).toEqual(
      { headline: 'Al menos 2.500 kcal', detail: '1 sin calorías · Tu objetivo: 2.000' })
  })

  it('only entries without calories show no calorie number', () => {
    expect(daySummary([], goals, TODAY, TODAY, 2)).toEqual({ headline: '2 anotados sin calorías', detail: 'Tu objetivo: 2.000' })
    expect(daySummary([], goals, '2026-12-27', TODAY, 1)).toEqual({ headline: '1 anotado sin calorías', detail: 'Tu objetivo: 2.000' })
  })

  it('without a goal, the same link as always', () => {
    expect(daySummary([], [], TODAY, TODAY, 2)).toEqual(
      { headline: '2 anotados sin calorías', link: { lead: 'Todavía sin objetivo', label: 'Poner uno' } })
    expect(daySummary(ate(850), [goal('2026-12-01')], TODAY, TODAY, 2)).toEqual(
      { headline: 'Al menos 850 kcal', detail: '2 sin calorías', link: { label: 'Poner un objetivo' } })
    expect(daySummary([], [], '2026-12-27', TODAY, 2)).toEqual({ headline: '2 anotados sin calorías' })
  })

  it('without marks it looks as always', () => {
    expect(daySummary(ate(850), goals, TODAY, TODAY, 0)).toEqual(daySummary(ate(850), goals, TODAY, TODAY))
    expect(daySummary([], [], '2026-12-27', TODAY, 0)).toEqual({ headline: 'No anotaste nada' })
  })
})
