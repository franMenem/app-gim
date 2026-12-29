import { entry, goal } from './testFixtures'
import { barText, trend, trendStart, weekAverage } from './trend'

const TODAY = '2026-12-30' // miércoles
const ate = (day: string, kcal: number) => entry({ day, grams: kcal, kcalPer100: 100 })
const EMPTY = 'Cuando anotes lo que comés, acá vas a ver cómo viene.'

describe('evolución: 2 semanas', () => {
  it('los últimos 14 días, uno por barra, hoy marcado', () => {
    const { bars } = trend('days', [ate('2026-12-16', 900), ate('2026-12-17', 1000), ate('2026-12-17', 500), ate(TODAY, 300)], [], TODAY)
    expect(bars).toHaveLength(14)
    expect(bars[0]).toEqual({ from: '2026-12-17', to: '2026-12-17', kcal: 1500, isToday: false })
    expect(bars[1].kcal).toBeUndefined()
    expect(bars[13]).toEqual({ from: TODAY, to: TODAY, kcal: 300, isToday: true })
  })

  it('cada barra con el objetivo de su día, con cortes', () => {
    const goals = [goal('2026-12-20', 2200), goal('2026-12-25'), goal('2026-12-28', 2500)]
    const { bars, reference } = trend('days', [], goals, TODAY)
    expect(bars.map((b) => b.goal)).toEqual([
      undefined, undefined, undefined, 2200, 2200, 2200, 2200, 2200, undefined, undefined, undefined, 2500, 2500, 2500])
    expect(reference).toBe('Tu objetivo')
  })

  it('la referencia nombra el objetivo si fue uno solo', () => {
    expect(trend('days', [], [goal('2026-12-25', 2200)], TODAY).reference).toBe('Objetivo: 2.200')
    expect(trend('days', [], [], TODAY).reference).toBeUndefined()
  })

  it('sin ninguna barra lo dice', () => {
    expect(trend('days', [ate('2026-12-01', 500)], [], TODAY).emptyText).toBe(EMPTY)
    expect(trend('days', [ate(TODAY, 500)], [], TODAY).emptyText).toBeUndefined()
  })
})

describe('evolución: 3 meses', () => {
  it('13 semanas de lunes a domingo, con el promedio de los días anotados', () => {
    const entries = [
      ate('2026-10-04', 9000), // domingo anterior a la primera semana
      ate('2026-10-05', 1000), ate('2026-10-11', 2001),
      ate('2026-12-27', 1800), // domingo
      ate('2026-12-28', 2000), ate(TODAY, 5000),
    ]
    const { bars } = trend('weeks', entries, [], TODAY)
    expect(bars).toHaveLength(13)
    expect(bars[0]).toEqual({ from: '2026-10-05', to: '2026-10-11', kcal: 1501, isToday: false })
    expect(bars[1].kcal).toBeUndefined() // semana sin anotaciones
    expect(bars[11].kcal).toBe(1800)
    expect(bars[12]).toEqual({ from: '2026-12-28', to: '2027-01-03', kcal: 2000, isToday: false })
  })

  it('el objetivo es el del último día de la semana', () => {
    const { bars } = trend('weeks', [], [goal('2026-12-23', 2200), goal('2026-12-30', 2500)], TODAY)
    expect(bars.slice(10).map((b) => b.goal)).toEqual([undefined, 2200, 2500])
  })

  it('el primer día no hay ninguna barra: hoy no entra', () => {
    expect(trend('weeks', [ate(TODAY, 500)], [], TODAY).emptyText).toBe(EMPTY)
  })
})

describe('promedio de los 7 días anteriores', () => {
  it('solo de los anotados, sin hoy', () => {
    const entries = [ate('2026-12-22', 9000), ate('2026-12-23', 1000), ate('2026-12-24', 1000), ate('2026-12-24', 1001),
      ate('2026-12-29', 1500), ate(TODAY, 100)]
    expect(weekAverage(entries, TODAY)).toEqual({ kcal: 1500, text: '3 de 7 días anotados' })
  })

  it('sin ninguno', () => {
    expect(weekAverage([ate(TODAY, 100)], TODAY)).toEqual({ text: 'Todavía no hay días para promediar.' })
  })
})

it('lo que se lee de una barra: la fecha y las calorías', () => {
  const day = { from: '2026-12-26', to: '2026-12-26', kcal: 2100, isToday: false }
  expect(barText(day, 'days')).toBe('sáb 26 dic: 2.100 kcal')
  expect(barText({ ...day, kcal: undefined }, 'days')).toBe('sáb 26 dic: sin anotar')
  const week = { from: '2026-12-21', to: '2026-12-27', kcal: 1980, isToday: false }
  expect(barText(week, 'weeks')).toBe('Semana del 21 dic: 1.980 kcal por día')
  expect(barText({ ...week, kcal: undefined }, 'weeks')).toBe('Semana del 21 dic: sin anotar')
})

it('desde dónde hay que leer: el lunes de hace 12 semanas', () => {
  expect(trendStart(TODAY)).toBe('2026-10-05')
  expect(trend('weeks', [], [], TODAY).bars[0].from).toBe(trendStart(TODAY))
})

describe('con anotaciones sin calorías', () => {
  const marked = (day: string) => ({ day })

  it('2 semanas: el día no tiene barra y dice que se anotó sin total', () => {
    const { bars, emptyText, incomplete } = trend('days', [ate(TODAY, 500)], [], TODAY, [marked(TODAY), marked('2026-12-29')])
    expect(bars[13]).toEqual({ from: TODAY, to: TODAY, isToday: true, noTotal: 'day' })
    expect(bars[12].noTotal).toBe('day')
    expect(emptyText).toBeUndefined()
    expect(incomplete).toBe(true)
    expect(barText(bars[12], 'days')).toBe('mar 29 dic: anotado, sin total de calorías')
  })

  it('3 meses: las cuatro filas', () => {
    const week = (entries: ReturnType<typeof ate>[], marks: Array<{ day: string }>) => trend('weeks', entries, [], TODAY, marks).bars
    const complete = week([ate('2026-12-21', 1900), ate('2026-12-22', 9000)], [marked('2026-12-22')])[11]
    expect(complete).toEqual({ from: '2026-12-21', to: '2026-12-27', kcal: 1900, isToday: false, partial: true })
    expect(barText(complete, 'weeks')).toBe('Semana del 21 dic: 1.900 kcal por día con total')
    const none = week([], [marked('2026-12-22')])[11]
    expect(barText(none, 'weeks')).toBe('Semana del 21 dic: anotado, sin total de calorías')
    const todayOnly = week([], [marked(TODAY)])[12]
    expect(barText(todayOnly, 'weeks')).toBe('Semana del 28 dic: anotado hoy, todavía sin promedio')
    const caloriesToday = week([ate(TODAY, 500)], [])[12]
    expect(barText(caloriesToday, 'weeks')).toBe('Semana del 28 dic: sin anotar')
  })

  it('3 meses con solo marcas de hoy: la figura se ve', () => {
    expect(trend('weeks', [], [], TODAY, [marked(TODAY)]).emptyText).toBeUndefined()
  })

  it('promedio: solo los días con total, y lo dice', () => {
    const entries = [ate('2026-12-28', 1000), ate('2026-12-29', 3000)]
    expect(weekAverage(entries, TODAY, [marked('2026-12-29')])).toEqual({ kcal: 1000, text: '1 de 7 días con total' })
    expect(weekAverage([], TODAY, [marked('2026-12-29')])).toEqual({ text: '0 de 7 días con total' })
    expect(weekAverage(entries, TODAY, [marked(TODAY)])).toEqual({ kcal: 2000, text: '2 de 7 días anotados' })
  })
})
