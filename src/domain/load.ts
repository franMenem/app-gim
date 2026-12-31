import { formatWeight } from './text'

/** `steps`: un porcentaje por serie, en orden; entonces `low` es el de la primera y no hay `high`. */
export type Percent = { low: number; high?: number; steps?: number[] }
export type Load =
  | { kind: 'text' }
  | { kind: 'fixed'; percent: Percent }
  | { kind: 'weeks'; weeks: Array<{ from: number; to: number; percent?: Percent }> }
export type PlannedLoad =
  | { state: 'none' }
  | { state: 'noMax'; percent: Percent; weekly: boolean }
  /** Hay un RM que cuenta el cuerpo y no se pudo leer el perfil. */
  | { state: 'unknown'; percent: Percent; weekly: boolean }
  /** `maxKg` es el total si cuenta el cuerpo (`body`); entonces unos kilos bajo 0 son la ayuda que haría falta. */
  | { state: 'ready'; percent: Percent; weekly: boolean; maxKg: number; body?: BodyBase; lowKg: number; highKg?: number; stepsKg?: number[] }
type BodyBase = { totalKg: number; bodyKg: number; since?: string }
/** Sobre qué se calcula: el RM de lastre, o el total y el peso actual de un ejercicio con peso corporal. */
export type RmBase = number | BodyBase | 'unknown'

const MIN_PERCENT = 1
const MAX_PERCENT = 120
/** Debajo de esto, un valor de una lista suele ser otra cosa ("5/75%"): se calcula igual, pero se avisa. */
const LOW_STEP = 30
/** "75%", "70-75%", "70%-75%", con "RM" o "1RM" opcional al final, solo o con "de" o "del". */
const PERCENT = /^(\d+(?:[.,]\d+)?)(?:(?:\s*%)?\s*[-–]\s*(\d+(?:[.,]\d+)?))?\s*%(?:\s*(?:del?\s+)?1?RM)?$/i
/** "70/75/80%": uno por serie, con el "%" obligatorio al final y opcional en los demás. */
const STEPS = /^(?:\d+(?:[.,]\d+)?(?:\s*%)?\s*\/\s*)+\d+(?:[.,]\d+)?\s*%(?:\s*(?:del?\s+)?1?RM)?$/i
const RM_SUFFIX = /\s*(?:del?\s+)?1?RM$/i
const WEEK_HEADER = /sem(?:anas?)?\s*(\d+)(?:\s*[-–]\s*(\d+))?\s*:/giu
const EDGE_SEPARATORS = /^[\s·;|/,]+|[\s·;|/,]+$/g

const toNumber = (value: string) => Number(value.replace(',', '.'))
const inRange = (value: number) => value >= MIN_PERCENT && value <= MAX_PERCENT

/** Los valores de una lista tal como está escrita, con los repetidos. */
function stepValues(text: string): number[] | undefined {
  if (!STEPS.test(text)) return undefined
  const steps = text.replace(RM_SUFFIX, '').match(/\d+(?:[.,]\d+)?/g)!.map(toNumber)
  return steps.every(inRange) ? steps : undefined
}

const allEqual = (values: number[]) => values.every((value) => value === values[0])

function parseSteps(text: string): Percent | undefined {
  const steps = stepValues(text)
  if (!steps) return undefined
  const [low] = steps
  // todos iguales es un porcentaje solo
  return allEqual(steps) ? { low } : { low, steps }
}

function parsePercent(text: string): Percent | undefined {
  const match = PERCENT.exec(text)
  if (!match) return parseSteps(text)
  const [low, high] = [match[1], match[2] ?? match[1]].map(toNumber).sort((a, b) => a - b)
  if (!inRange(low) || !inRange(high)) return undefined
  return low === high ? { low } : { low, high }
}

/**
 * Los encabezados de semanas, sin los "sem" pegados a una letra o un número. Se filtran acá porque Safari
 * entiende lookbehind recién desde la 16.4.
 */
function weekHeaders(source: string): RegExpExecArray[] {
  return [...source.matchAll(WEEK_HEADER)].filter((match) => !/[\p{L}\d]$/u.test(source.slice(0, match.index)))
}

/** El texto de un tramo, entre su encabezado de semanas y el siguiente. */
function segmentBody(source: string, headers: RegExpExecArray[], i: number): string {
  return source.slice(headers[i].index + headers[i][0].length, headers[i + 1]?.index).replace(EDGE_SEPARATORS, '')
}

/** Lee la columna `carga`. Lo que no sigue la forma exacta es `text`: se prefiere no calcular antes que calcular mal. */
export function parseLoad(text: string | undefined): Load {
  const source = text?.trim() ?? ''
  const headers = weekHeaders(source)
  if (!headers.length) {
    const percent = parsePercent(source)
    return percent ? { kind: 'fixed', percent } : { kind: 'text' }
  }

  if (source.slice(0, headers[0].index).replace(EDGE_SEPARATORS, '') !== '') return { kind: 'text' }
  const weeks = headers.map((header, i) => {
    const from = Number(header[1])
    const to = Number(header[2] ?? header[1])
    const body = segmentBody(source, headers, i)
    const percent = parsePercent(body)
    return percent ? { from, to, percent } : { from, to }
  })
  // Un rango al revés o dos tramos que pisan la misma semana son un error de tipeo: no se sabe qué quiso decir,
  // así que no se calcula ninguna.
  const overlaps = weeks.some((a, i) => weeks.some((b, j) => i < j && a.from <= b.to && b.from <= a.to))
  if (overlaps || weeks.some((w) => w.from > w.to) || !weeks.some((w) => w.percent)) return { kind: 'text' }
  return { kind: 'weeks', weeks }
}

/** Al múltiplo de 2,5 kg más cercano; por debajo de 10 kg, a 1 kg. Un peso mayor a 0 nunca queda en 0. */
export function roundLoad(kg: number): number {
  if (kg <= 0) return 0
  // sin esto un empate como 11,25 puede llegar como 11,249999999999998 y redondear para abajo
  const exact = Math.round(kg * 1e6) / 1e6
  const rounded = exact < 10 ? Math.round(exact) : Math.round(exact / 2.5) * 2.5
  return Math.max(1, rounded)
}

/** El lastre de un porcentaje del total: lo que pasa del cuerpo; bajo 0, la ayuda que haría falta. */
function addedWeightFor({ totalKg, bodyKg }: BodyBase, percent: number): number {
  const rest = Math.round(((totalKg * percent) / 100 - bodyKg) * 1e6) / 1e6
  return rest < 0 ? -roundLoad(-rest) : roundLoad(rest)
}

export function plannedLoad(targetLoad: string | undefined, week: number | undefined, base: RmBase | undefined): PlannedLoad {
  const load = parseLoad(targetLoad)
  if (load.kind === 'text') return { state: 'none' }

  // sin semana no hay tramo que valga; una rutina con cargas por semana siempre tiene una (`routineWeek`)
  const percent = load.kind === 'fixed'
    ? load.percent
    : load.weeks.find((w) => week !== undefined && w.from <= week && week <= w.to)?.percent
  if (!percent) return { state: 'none' }

  const weekly = load.kind === 'weeks'
  if (base === undefined) return { state: 'noMax', percent, weekly }
  if (base === 'unknown') return { state: 'unknown', percent, weekly }
  const body = typeof base === 'object' ? base : undefined
  const kgFor = (p: number) => (typeof base === 'object' ? addedWeightFor(base, p) : roundLoad((base * p) / 100))
  const maxKg = typeof base === 'object' ? base.totalKg : base
  const ready: PlannedLoad = { state: 'ready', percent, weekly, maxKg, ...(body ? { body } : {}), lowKg: kgFor(percent.low) }
  if (percent.steps) return { ...ready, stepsKg: percent.steps.map(kgFor) }
  return percent.high === undefined ? ready : { ...ready, highKg: kgFor(percent.high) }
}

export function hasPercent(targetLoad: string | undefined): boolean {
  return parseLoad(targetLoad).kind !== 'text'
}

/** Hay un "%" que no se va a calcular: en el texto entero o en alguno de los tramos por semana. */
export function hasUnreadPercent(targetLoad: string | undefined): boolean {
  const source = targetLoad?.trim() ?? ''
  if (!source.includes('%')) return false
  if (parseLoad(source).kind !== 'weeks') return !hasPercent(source)
  const headers = weekHeaders(source)
  return headers.some((_, i) => {
    const body = segmentBody(source, headers, i)
    return body.includes('%') && !parsePercent(body)
  })
}

export function formatPercent({ low, high, steps }: Percent): string {
  if (steps) return `${steps.map(formatWeight).join('/')}%`
  return `${high === undefined ? formatWeight(low) : `${formatWeight(low)}-${formatWeight(high)}`}%`
}

type PlannedKg = { lowKg: number; highKg?: number; stepsKg?: number[] }

/** Los kilos por serie; si todos redondean igual, uno solo. */
function joinSteps(stepsKg: number[], separator: string): string {
  return (allEqual(stepsKg) ? stepsKg.slice(0, 1) : stepsKg).map(formatWeight).join(separator)
}

// solo con peso corporal una carga queda en 0 o menos
const NO_ADDED_WEIGHT = 'Sin lastre'
/** Una lista con alguna serie sin lastre: la unidad va en cada número, para que "sin lastre" no quede con "kg". */
const mixedSteps = (stepsKg: number[], separator: string) =>
  stepsKg.map((kg) => (kg <= 0 ? NO_ADDED_WEIGHT.toLowerCase() : `${formatWeight(kg)} kg`)).join(separator)

export function formatPlannedKg({ lowKg, highKg, stepsKg }: PlannedKg): string {
  if (stepsKg) {
    if (stepsKg.every((kg) => kg <= 0)) return NO_ADDED_WEIGHT
    return stepsKg.some((kg) => kg <= 0) ? mixedSteps(stepsKg, ' · ') : `${joinSteps(stepsKg, ' · ')} kg`
  }
  if (lowKg <= 0) return highKg === undefined || highKg <= 0 ? NO_ADDED_WEIGHT : `${NO_ADDED_WEIGHT} a ${formatWeight(highKg)} kg`
  const range = highKg === undefined || highKg === lowKg ? formatWeight(lowKg) : `${formatWeight(lowKg)} a ${formatWeight(highKg)}`
  return `${range} kg`
}

/** Cuánta ayuda haría falta, con la carga más baja; sin necesitarla, nada. */
export function helpText({ lowKg, highKg, stepsKg }: PlannedKg): string | undefined {
  const least = stepsKg ? Math.min(...stepsKg) : lowKg
  if (!(least < 0)) return undefined
  const several = stepsKg ? !allEqual(stepsKg) : highKg !== undefined
  return `Necesitarías ${several ? 'hasta' : 'unos'} ${formatWeight(-least)} kg de ayuda (banda o máquina)`
}

/**
 * Avisos, que no frenan, sobre un porcentaje por serie: que no coincida con las series y que un valor sea muy bajo.
 * En las cargas por semana, cada aviso nombra el primer tramo que lo cumple.
 */
export function stepsNotice(targetLoad: string | undefined, sets: number): string[] {
  if (parseLoad(targetLoad).kind === 'text') return []
  // se lee del texto y no del porcentaje ya leído, que junta los valores iguales: "5/5%" también tiene que avisar
  const source = targetLoad!.trim()
  const headers = weekHeaders(source)
  const segments = headers.length
    ? headers.map((header, i) => {
        const [, from, to = from] = header
        return { prefix: `Sem ${from === to ? from : `${from}-${to}`}: `, steps: stepValues(segmentBody(source, headers, i)) }
      })
    : [{ prefix: '', steps: stepValues(source) }]
  const lists = segments.flatMap(({ prefix, steps }) => (steps ? [{ prefix, steps }] : []))

  const notices: string[] = []
  // con todos iguales, que no coincidan las cantidades no cambia nada
  const uneven = lists.find(({ steps }) => steps.length !== sets && !allEqual(steps))
  if (uneven) {
    const { prefix, steps } = uneven
    const rest = steps.length < sets ? `las que sobran usan ${formatWeight(steps[steps.length - 1])}%` : 'los de más no se usan'
    notices.push(`${prefix}Hay ${steps.length} porcentajes y ${sets} ${sets === 1 ? 'serie' : 'series'}: ${rest}.`)
  }
  const low = lists.find(({ steps }) => steps.some((step) => step < LOW_STEP))
  if (low) notices.push(`${low.prefix}¿${formatWeight(low.steps.find((step) => step < LOW_STEP)!)} % de tu RM? Revisá la carga`)
  return notices
}

/**
 * Qué le pasa a la carga si el RM pasa de `before` a `after`: un renglón por porcentaje distinto,
 * y ninguno para los que quedan en los mismos kilos.
 */
export function loadEffects(
  targetLoads: Array<string | undefined>, week: number | undefined, before_: RmBase | undefined, after_: RmBase,
): string[] {
  const lines = new Map<string, string>()
  // los rangos van con guion: "de 42,5 a 45 a 45 a 47,5 kg" no se entendería
  const kilos = (p: PlannedKg) => {
    if (p.stepsKg) {
      if (p.stepsKg.every((kg) => kg <= 0)) return 'sin lastre'
      return p.stepsKg.some((kg) => kg <= 0) ? mixedSteps(p.stepsKg, '/') : joinSteps(p.stepsKg, '/')
    }
    if (p.lowKg <= 0) return p.highKg === undefined || p.highKg <= 0 ? 'sin lastre' : `sin lastre-${formatWeight(p.highKg)}`
    return p.highKg === undefined || p.highKg === p.lowKg ? formatWeight(p.lowKg) : `${formatWeight(p.lowKg)}-${formatWeight(p.highKg)}`
  }
  // con "sin lastre" adentro, la unidad no se puede agregar al final sin más
  const withUnit = (text: string) => {
    if (!text.includes('sin lastre')) return `${text} kg`
    return text.startsWith('sin lastre-') ? `sin lastre a ${text.slice(11)} kg` : text
  }
  for (const targetLoad of targetLoads) {
    const after = plannedLoad(targetLoad, week, after_)
    if (after.state !== 'ready') continue
    const percent = formatPercent(after.percent)
    if (lines.has(percent)) continue
    const before = plannedLoad(targetLoad, week, before_)
    if (before.state === 'ready' && kilos(before) === kilos(after)) continue
    const subject = `Tu carga${after.weekly ? ' de esta semana' : ''} (${percent})`
    const to = kilos(after)
    if (before.state !== 'ready') {
      lines.set(percent, `${subject} va a ser ${to === 'sin lastre' ? to : `de ${withUnit(to)}`}.`)
      continue
    }
    const from = kilos(before)
    const plain = !from.includes('sin') && !to.includes('sin')
    lines.set(percent, `${subject} pasa de ${plain ? from : withUnit(from)} a ${plain ? `${to} kg` : withUnit(to)}.`)
  }
  return [...lines.values()]
}
