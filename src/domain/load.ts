import { formatWeight } from './text'

/** `steps`: one percentage per set, in order; then `low` is the first one's and there is no `high`. */
export type Percent = { low: number; high?: number; steps?: number[] }
export type Load =
  | { kind: 'text' }
  | { kind: 'fixed'; percent: Percent }
  | { kind: 'weeks'; weeks: Array<{ from: number; to: number; percent?: Percent }> }
export type PlannedLoad =
  | { state: 'none' }
  | { state: 'noMax'; percent: Percent; weekly: boolean }
  /** There is a 1RM that counts the body and the profile could not be read. */
  | { state: 'unknown'; percent: Percent; weekly: boolean }
  /**
   * `maxKg` is the total if it counts the body (`body`); then kilos below 0 are the assistance that would be needed.
   */
  | { state: 'ready'; percent: Percent; weekly: boolean; maxKg: number; body?: BodyBase; lowKg: number; highKg?: number; stepsKg?: number[] }
type BodyBase = { totalKg: number; bodyKg: number; since?: string }
/** What it is calculated on: the added-weight 1RM, or the total and current weight of a bodyweight exercise. */
export type RmBase = number | BodyBase | 'unknown'

const MIN_PERCENT = 1
const MAX_PERCENT = 120
/** Below this, a value in a list is usually something else ("5/75%"): it is still calculated, but with a warning. */
const LOW_STEP = 30
/** "75%", "70-75%", "70%-75%", with an optional "RM" or "1RM" at the end, alone or with "de" or "del". */
const PERCENT = /^(\d+(?:[.,]\d+)?)(?:(?:\s*%)?\s*[-–]\s*(\d+(?:[.,]\d+)?))?\s*%(?:\s*(?:del?\s+)?1?RM)?$/i
/** "70/75/80%": one per set, with the "%" mandatory at the end and optional on the others. */
const STEPS = /^(?:\d+(?:[.,]\d+)?(?:\s*%)?\s*\/\s*)+\d+(?:[.,]\d+)?\s*%(?:\s*(?:del?\s+)?1?RM)?$/i
const RM_SUFFIX = /\s*(?:del?\s+)?1?RM$/i
const WEEK_HEADER = /sem(?:anas?)?\s*(\d+)(?:\s*[-–]\s*(\d+))?\s*:/giu
const EDGE_SEPARATORS = /^[\s·;|/,]+|[\s·;|/,]+$/g

const toNumber = (value: string) => Number(value.replace(',', '.'))
const inRange = (value: number) => value >= MIN_PERCENT && value <= MAX_PERCENT

/** The values of a list as written, including repeats. */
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
  // all equal is a single percentage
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
 * The week headers, without the "sem" stuck to a letter or a number. They are filtered here because Safari
 * only understands lookbehind from 16.4 on.
 */
function weekHeaders(source: string): RegExpExecArray[] {
  return [...source.matchAll(WEEK_HEADER)].filter((match) => !/[\p{L}\d]$/u.test(source.slice(0, match.index)))
}

/** The text of a segment, between its week header and the next one. */
function segmentBody(source: string, headers: RegExpExecArray[], i: number): string {
  return source.slice(headers[i].index + headers[i][0].length, headers[i + 1]?.index).replace(EDGE_SEPARATORS, '')
}

/**
 * Reads the `carga` column. What does not follow the exact form is `text`: better not calculate than calculate wrong.
 */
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
  // A reversed range or two segments that cover the same week are a typo: there is no telling what was meant,
  // so none of them is calculated.
  const overlaps = weeks.some((a, i) => weeks.some((b, j) => i < j && a.from <= b.to && b.from <= a.to))
  if (overlaps || weeks.some((w) => w.from > w.to) || !weeks.some((w) => w.percent)) return { kind: 'text' }
  return { kind: 'weeks', weeks }
}

/** To the nearest multiple of 2.5 kg; below 10 kg, to 1 kg. A weight greater than 0 never ends up as 0. */
export function roundLoad(kg: number): number {
  if (kg <= 0) return 0
  // without this a tie like 11.25 may arrive as 11.249999999999998 and round down
  const exact = Math.round(kg * 1e6) / 1e6
  const rounded = exact < 10 ? Math.round(exact) : Math.round(exact / 2.5) * 2.5
  return Math.max(1, rounded)
}

/** The added weight of a percentage of the total: what goes beyond the body; below 0, the assistance needed. */
function addedWeightFor({ totalKg, bodyKg }: BodyBase, percent: number): number {
  const rest = Math.round(((totalKg * percent) / 100 - bodyKg) * 1e6) / 1e6
  return rest < 0 ? -roundLoad(-rest) : roundLoad(rest)
}

export function plannedLoad(targetLoad: string | undefined, week: number | undefined, base: RmBase | undefined): PlannedLoad {
  const load = parseLoad(targetLoad)
  if (load.kind === 'text') return { state: 'none' }

  // without a week no segment applies; a routine with weekly loads always has one (`routineWeek`)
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

/** There is a "%" that will not be calculated: in the whole text or in one of the weekly segments. */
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

/** The kilos per set; if they all round to the same, just one. */
function joinSteps(stepsKg: number[], separator: string): string {
  return (allEqual(stepsKg) ? stepsKg.slice(0, 1) : stepsKg).map(formatWeight).join(separator)
}

// only with bodyweight can a load end up at 0 or less
const NO_ADDED_WEIGHT = 'Sin lastre'
/** A list with some set without added weight: the unit goes on each number, so "sin lastre" does not get "kg". */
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

/** How much assistance would be needed, at the lowest load; if none is needed, nothing. */
export function helpText({ lowKg, highKg, stepsKg }: PlannedKg): string | undefined {
  const least = stepsKg ? Math.min(...stepsKg) : lowKg
  if (!(least < 0)) return undefined
  const several = stepsKg ? !allEqual(stepsKg) : highKg !== undefined
  return `Necesitarías ${several ? 'hasta' : 'unos'} ${formatWeight(-least)} kg de ayuda (banda o máquina)`
}

/**
 * Warnings, which do not block, about a percentage per set: that it does not match the sets and that a value is very
 * low. In weekly loads, each warning names the first segment that meets it.
 */
export function stepsNotice(targetLoad: string | undefined, sets: number): string[] {
  if (parseLoad(targetLoad).kind === 'text') return []
  // read from the text and not from the already-read percentage, which merges equal values: "5/5%" has to warn too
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
  // with all of them equal, a mismatch in the counts changes nothing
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
 * What happens to the load if the 1RM goes from `before` to `after`: one line per distinct percentage,
 * and none for those that stay at the same kilos.
 */
export function loadEffects(
  targetLoads: Array<string | undefined>, week: number | undefined, before_: RmBase | undefined, after_: RmBase,
): string[] {
  const lines = new Map<string, string>()
  // ranges take a dash: "de 42,5 a 45 a 45 a 47,5 kg" would not be understood
  const kilos = (p: PlannedKg) => {
    if (p.stepsKg) {
      if (p.stepsKg.every((kg) => kg <= 0)) return 'sin lastre'
      return p.stepsKg.some((kg) => kg <= 0) ? mixedSteps(p.stepsKg, '/') : joinSteps(p.stepsKg, '/')
    }
    if (p.lowKg <= 0) return p.highKg === undefined || p.highKg <= 0 ? 'sin lastre' : `sin lastre-${formatWeight(p.highKg)}`
    return p.highKg === undefined || p.highKg === p.lowKg ? formatWeight(p.lowKg) : `${formatWeight(p.lowKg)}-${formatWeight(p.highKg)}`
  }
  // with "sin lastre" inside, the unit cannot just be appended at the end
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
