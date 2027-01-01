import { describe, expect, test } from 'vitest'
import cases from './fixtures/stock.json'
import { isDose, stockOf, type StockPlan } from './stock'
import type { ReminderLog, StockEvent } from './types'

describe('what is left (the same cases as the server)', () => {
  test.each(cases)('$nombre', ({ plan, horas: hours, movimientos: movements, tomas: doses, queda: remaining }) => {
    const stock = stockOf(plan as StockPlan, hours, movements as unknown as StockEvent[], doses as unknown as ReminderLog[])
    expect(stock ?? null).toEqual(remaining)
  })

  test('the order in which the rows arrive changes nothing', () => {
    for (const { plan, horas: hours, movimientos: movements, tomas: doses, queda: remaining } of cases) {
      const reversed = <T,>(rows: unknown[]) => [...rows].reverse() as T[]
      expect(stockOf(plan as StockPlan, hours, reversed<StockEvent>(movements), reversed<ReminderLog>(doses)) ?? null).toEqual(remaining)
    }
  })
})

test('a dose is 0.01 or more, with 2 decimals at most', () => {
  for (const good of [0.01, 0.5, 1, 2.25, 5, 1000.99]) expect([good, isDose(good)]).toEqual([good, true])
  for (const bad of [0, 0.009, 1.005, -1, Number.NaN, Number.POSITIVE_INFINITY, '1', null]) expect([bad, isDose(bad)]).toEqual([bad, false])
})
