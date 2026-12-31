import { lastDoneByDay, lastWeek, nextDayId, routineWeek, suggestedDayId, weekCompletedAt } from './schedule'
import type { Routine, RoutineDay, RoutineItem, RoutineTree, Session } from './types'

const stamp = { createdAt: '2026-09-01T00:00:00.000Z', updatedAt: '2026-09-01T00:00:00.000Z' }
function day(id: string, position: number): RoutineDay { return { id, routineId: 'r1', position, name: id, ...stamp } }
function session(id: string, dayId: string, finishedAt?: string): Session {
  return { id, routineId: 'r1', dayId, startedAt: '2026-10-01T09:00:00.000Z', finishedAt, overrides: { swaps: {}, joins: [] }, ...stamp }
}
// Passed out of order on purpose: the routine's order is `position`.
const days = [day('mie', 3), day('lun', 1), day('mar', 2)]

test('suggested day: with no sessions, the first in the routine', () => {
  expect(suggestedDayId(days, [])).toBe('lun')
  expect(suggestedDayId([], [])).toBeUndefined()
})

test('suggested day: the one after the last finished, going back to the first after the last', () => {
  const monday = session('s1', 'lun', '2026-10-06T10:00:00.000Z')
  const tuesday = session('s2', 'mar', '2026-10-07T10:00:00.000Z')
  const wednesday = session('s3', 'mie', '2026-10-08T10:00:00.000Z')
  expect(suggestedDayId(days, [monday])).toBe('mar')
  expect(suggestedDayId(days, [monday, tuesday])).toBe('mie')
  expect(suggestedDayId(days, [monday, tuesday, wednesday])).toBe('lun')
})

test('suggested day: the latest by date counts, not by array order, ignoring open sessions and other routines', () => {
  const older = session('s1', 'mie', '2026-10-01T10:00:00.000Z')
  const newer = session('s2', 'lun', '2026-10-08T10:00:00.000Z')
  const openOne = session('s3', 'mar')
  const otherRoutine = session('s4', 'otro-dia', '2026-10-20T10:00:00.000Z')
  expect(suggestedDayId(days, [newer, older, openOne, otherRoutine])).toBe('mar')
})

test('lastDoneByDay: dayId → the most recent finish date', () => {
  const finished = [
    session('s1', 'lun', '2026-10-06T10:00:00.000Z'), session('s2', 'lun', '2026-10-13T10:00:00.000Z'),
    session('s3', 'mar', '2026-10-07T10:00:00.000Z'), session('s4', 'mie'),
  ]
  expect(lastDoneByDay(finished)).toEqual({ lun: '2026-10-13T10:00:00.000Z', mar: '2026-10-07T10:00:00.000Z' })
  expect(lastDoneByDay([])).toEqual({})
})

function routine(extra: Partial<Routine>): Routine {
  return { id: 'r1', name: 'Rutina', formatVersion: 1, isActive: true, ...stamp, ...extra }
}
/** A tree with one day for each list of loads; an empty list is a day without exercises. */
function tree(extra: Partial<Routine>, loadsByDay: Array<Array<string | undefined>> = [[undefined]]): RoutineTree {
  return {
    routine: routine(extra),
    days: loadsByDay.map((loads, position) => ({
      ...day(`d${position + 1}`, position),
      items: loads.map((targetLoad, i): RoutineItem => ({
        id: `d${position + 1}-${i}`, dayId: `d${position + 1}`, position: i, block: 'Fuerza', name: 'Sentadilla', sets: 3, reps: '5',
        alternatives: [], ...(targetLoad === undefined ? {} : { targetLoad }), ...stamp,
      })),
    })),
  }
}

const today = new Date('2026-10-26T12:00:00.000Z')
/** Activated 14 days ago: by date it is week 3. */
const activatedAt = '2026-10-12T12:00:00.000Z'

test('routineWeek: with no duration or weekly percentage loads, the routine does not use weeks', () => {
  expect(routineWeek(tree({}), false, today)).toBeUndefined()
  expect(routineWeek(tree({ currentWeek: 3, activatedAt }, [['75%', '60 kg']]), true, today)).toBeUndefined()
  // without any percentage it is text and does not count
  expect(routineWeek(tree({}, [['Sem 1-2: 60 kg · Sem 3-4: 65 kg']]), true, today)).toBeUndefined()
})

test('lastWeek: the greater of the duration and what the percentage loads name; 0 if it does not use weeks', () => {
  expect(lastWeek(undefined, ['75%', undefined, 'Sem 1-4: 60 kg'])).toBe(0)
  expect(lastWeek(undefined, ['Sem 1-2: 70%', 'Sem 1-2: 70% · Sem 3-5: 75%'])).toBe(5)
  expect(lastWeek(8, ['Sem 1-4: 70%'])).toBe(8)
  // the last segment counts even if it is not a percentage
  expect(lastWeek(3, ['Sem 1-4: 70% · Sem 5: 70 kg'])).toBe(5)
})

test('routineWeek: the chosen one stays between 1 and the last and does not depend on the date', () => {
  expect(routineWeek(tree({ durationWeeks: 6, currentWeek: 2, activatedAt }), true, today)).toEqual({ week: 2, of: 6, chosen: true, ask: false })
  expect(routineWeek(tree({ durationWeeks: 6, currentWeek: 9 }), true, today)).toMatchObject({ week: 6, of: 6 })
  expect(routineWeek(tree({ durationWeeks: 6, currentWeek: 0 }), true, today)).toMatchObject({ week: 1, of: 6 })
})

test('routineWeek: none chosen and sessions done, with a duration the week by date is proposed and asked', () => {
  expect(routineWeek(tree({ durationWeeks: 6, activatedAt }), true, today)).toEqual({ week: 3, of: 6, chosen: false, ask: true })
  // capped at the duration, like the one the app had been showing
  expect(routineWeek(tree({ durationWeeks: 2, activatedAt }, [['Sem 1-4: 70%']]), true, today)).toMatchObject({ week: 2, of: 4 })
  expect(routineWeek(tree({ durationWeeks: 6 }), true, today)).toMatchObject({ week: 1, ask: true })
  expect(routineWeek(tree({ durationWeeks: 6, activatedAt: '2026-11-30T00:00:00.000Z' }), true, today)).toMatchObject({ week: 1 })
})

test('routineWeek: without a duration the proposal is week 1', () => {
  expect(routineWeek(tree({ activatedAt }, [['Sem 1-2: 70% · Sem 3-4: 75%']]), true, today)).toEqual({ week: 1, of: 4, chosen: false, ask: true })
})

test('routineWeek: with no sessions done, or with a single week, week 1 applies and nothing is asked', () => {
  expect(routineWeek(tree({ durationWeeks: 6, activatedAt }), false, today)).toEqual({ week: 1, of: 6, chosen: false, ask: false })
  expect(routineWeek(tree({ durationWeeks: 1, activatedAt }), true, today)).toEqual({ week: 1, of: 1, chosen: false, ask: false })
})

const done = (id: string, dayId: string, week: number | undefined, finishedAt?: string, routineId = 'r1'): Session =>
  ({ ...session(id, dayId, finishedAt), routineId, ...(week === undefined ? {} : { week }) })
const two = [[undefined], [undefined]]
const at = (day: number, hour = 10) => `2026-10-${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}:00:00.000Z`

test('weekCompletedAt: every day with exercises done in that week; returns the finish of the one that completed it', () => {
  const monday = done('s1', 'd1', 2, at(11))
  const tuesday = done('s2', 'd2', 2, at(12))
  const again = done('s3', 'd1', 2, at(14))
  expect(weekCompletedAt(tree({}, two), [again, tuesday, monday], 2)).toBe(at(12))
  expect(weekCompletedAt(tree({}, two), [monday], 2)).toBeUndefined()
  expect(weekCompletedAt(tree({}, two), [], 2)).toBeUndefined()
  // a day without exercises is not required
  expect(weekCompletedAt(tree({}, [[undefined], []]), [monday], 2)).toBe(at(11))
})

test('weekCompletedAt: other week, no week, open, other routine and before-the-cutoff ones do not count', () => {
  const monday = done('s1', 'd1', 2, at(11))
  for (const tuesday of [
    done('s2', 'd2', 1, at(12)), done('s2', 'd2', undefined, at(12)), done('s2', 'd2', 2), done('s2', 'd2', 2, at(12), 'r2'),
  ]) expect(weekCompletedAt(tree({}, two), [monday, tuesday], 2)).toBeUndefined()

  const tuesday = done('s2', 'd2', 2, at(12))
  expect(weekCompletedAt(tree({ weekCutAt: at(11) }, two), [monday, tuesday], 2)).toBeUndefined()
  expect(weekCompletedAt(tree({ weekCutAt: at(10) }, two), [monday, tuesday], 2)).toBe(at(12))
  // the cutoff and the finish time are compared as dates, not as text
  expect(weekCompletedAt(tree({ weekCutAt: '2026-10-11T08:00:00-03:00' }, two), [monday, tuesday], 2)).toBeUndefined()
})

test('weekCompletedAt: with no days with exercises there is no complete week', () => {
  expect(weekCompletedAt(tree({}, []), [], 1)).toBeUndefined()
  expect(weekCompletedAt(tree({}, [[]]), [done('s1', 'd1', 1, at(11))], 1)).toBeUndefined()
})

const four = [[undefined], [undefined], [undefined], [undefined]]
const chosen = { week: 2, of: 4, chosen: true, ask: false }
const next = (sessions: Session[], routine: Partial<Routine> = {}, loads: Array<Array<string | undefined>> = four, shown = chosen) =>
  nextDayId(tree(routine, loads), sessions, shown)

test('nextDayId: the one after the last done this week, among those left, going back to the first', () => {
  expect(next([done('s1', 'd1', 2, at(11))])).toBe('d2')
  // skipped 2
  expect(next([done('s1', 'd1', 2, at(11)), done('s2', 'd3', 2, at(12))])).toBe('d4')
  expect(next([done('s1', 'd3', 2, at(11)), done('s2', 'd4', 2, at(12))])).toBe('d1')
  // skips those already done
  expect(next([done('s1', 'd1', 2, at(11)), done('s2', 'd2', 2, at(12)), done('s3', 'd4', 2, at(13)), done('s4', 'd1', 2, at(14))])).toBe('d3')
})

test('nextDayId: with none done this week, the first', () => {
  expect(next([done('s1', 'd2', 1, at(11))])).toBe('d1')
  expect(next([])).toBe('d1')
  expect(next([done('s1', 'd2', 2, at(11))], { weekCutAt: at(12) })).toBe('d1')
})

test('nextDayId: with the week complete and unanswered, the one after the last done', () => {
  expect(next([done('s1', 'd2', 2, at(11)), done('s2', 'd1', 2, at(12))], {}, two)).toBe('d2')
})

test('nextDayId: skips the days without exercises', () => {
  const loads = [[], [undefined], [], [undefined]]
  expect(next([], {}, loads)).toBe('d2')
  expect(next([done('s1', 'd2', 2, at(11))], {}, loads)).toBe('d4')
  // the last one done was emptied afterwards
  expect(next([done('s1', 'd3', 2, at(11))], {}, loads)).toBe('d4')
  expect(next([done('s1', 'd2', 2, at(11)), done('s2', 'd4', 2, at(12))], {}, loads)).toBe('d2')
})

test('nextDayId: no chosen week, no weeks, or a last session without a week: the usual rule', () => {
  const sessions = [done('s1', 'd3', 2, at(11))]
  expect(next(sessions, {}, four, { ...chosen, chosen: false })).toBe('d4')
  expect(nextDayId(tree({}, four), sessions, undefined)).toBe('d4')
  expect(next([done('s1', 'd1', 2, at(11)), done('s2', 'd3', undefined, at(12))])).toBe('d4')
  // no day with exercises
  expect(next([done('s1', 'd1', 2, at(11))], {}, [[], []])).toBe('d2')
})
