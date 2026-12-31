/**
 * Qué parte de la referencia impresa se guarda cuando trae varios grupos. Los rótulos son listas cerradas: con
 * cualquier palabra de más, se guarda el texto completo y no se compara.
 */
import { normalizeText } from '../numbers'
import { parseReference } from '../reference'
import type { ReferenceOption, ResolvedReference, SexChoice } from './types'

type Kind = 'sex' | 'population' | 'age' | 'condition'
interface Label {
  text: string
  value: string
}
type Labels = Partial<Record<Kind, Label>>

const CONDITIONS = 'con ayuno|sin ayuno|matinal|vespertino'
const END = '(?=$|[ :(])'
/** El orden importa: "Hombres adultos" antes que "Hombres". */
const LABELS: [pattern: RegExp, kinds: (match: string) => Labels][] = [
  [new RegExp(`^(?:hombres adultos|mujeres adultas)${END}`, 'i'), (match) => ({
    sex: { text: match, value: match.slice(0, 7).toLowerCase() }, population: { text: '', value: 'adultos' },
  })],
  [new RegExp(`^(?:hombres|mujeres)${END}`, 'i'), (match) => ({ sex: { text: match, value: match.toLowerCase() } })],
  [new RegExp(`^(?:población adulta|adultos)${END}`, 'i'), (match) => ({ population: { text: match, value: 'adultos' } })],
  [new RegExp(`^niños${END}`, 'i'), (match) => ({ population: { text: match, value: 'niños' } })],
  [new RegExp(`^(?:edad \\d+ ?- ?\\d+ años|\\d+ a \\d+ años|a partir de \\d+ años)${END}`, 'i'),
    (match) => ({ age: { text: match, value: match } })],
  [new RegExp(`^(?:${CONDITIONS})${END}`, 'i'), (match) => ({ condition: { text: match, value: match.toLowerCase() } })],
]
/** Un rótulo de sexo o población unido a otra cosa ("Niños y adultos mayores"): no se sabe a quiénes nombra. */
const JOINED = /^(?:hombres adultos|mujeres adultas|hombres|mujeres|población adulta|adultos|niños) ?(?:\/|(?:y|e|o)(?=$|[ :(]))/i
/** La condición entre paréntesis, después del rango. */
const TRAILING = new RegExp(`\\( ?(${CONDITIONS}) ?\\)$`, 'i')

interface Line {
  labels: Labels
  /** El rango, si la línea trae uno y nada más. */
  range?: string
  /** Quedaron palabras fuera de las listas. */
  unknown: boolean
  /** Trae un rótulo compuesto: no se puede saber qué descartar. */
  joined?: boolean
}

function readLine(line: string, unit: string | undefined): Line {
  let rest = normalizeText(line).replace(/ +/g, ' ').trim()
  const labels: Labels = {}
  const add = (found: Labels) => {
    if (Object.keys(found).some((kind) => kind in labels)) return false
    Object.assign(labels, found)
    return true
  }
  for (let again = true; again;) {
    again = false
    if (JOINED.test(rest)) return { labels, unknown: true, joined: true }
    for (const [pattern, kinds] of LABELS) {
      const match = pattern.exec(rest)?.[0]
      if (!match || !add(kinds(match))) continue
      rest = rest.slice(match.length).replace(/^ ?:? ?/, '')
      again = true
      break
    }
  }
  const trailing = TRAILING.exec(rest)
  if (trailing && add({ condition: { text: trailing[1], value: trailing[1].toLowerCase() } })) {
    rest = rest.slice(0, trailing.index).trim()
  }
  if (rest === '') return { labels, unknown: false }
  const kind = parseReference(rest, unit).kind
  return kind === 'range' || kind === 'ambiguous' ? { labels, range: rest, unknown: false } : { labels, unknown: true }
}

const origin = ({ sex, population, age, condition }: Labels) =>
  [sex, population, age, condition].flatMap((label) => (label?.text ? [label.text] : [])).join(', ')

export function resolveReference(refLines: string[], sex: SexChoice, unit?: string): ResolvedReference {
  if (refLines.length === 0) return {}
  const full = { refText: refLines.join(' · ') }
  const lines = refLines.map((line) => readLine(line, unit))

  const bySex = lines.some((line) => line.labels.sex)
  const byPopulation = lines.some((line) => line.labels.population?.value === 'niños')
  if ((bySex && sex === 'ninguno') || lines.some((line) => line.joined)) return full

  // Un rótulo sin rango vale para las siguientes; con rango, vale para la suya y corta el anterior de su clase.
  const current: Labels = {}
  const ranges: { range: string; labels: Labels }[] = []
  for (const line of lines) {
    const labels = { ...current, ...line.labels }
    for (const kind of Object.keys(line.labels) as Kind[]) {
      if (line.range === undefined) current[kind] = line.labels[kind]
      else delete current[kind]
    }
    if (labels.population?.value === 'niños' || (labels.sex && labels.sex.value !== sex)) continue
    if (line.unknown) return full
    if (line.range === undefined) continue
    if ((bySex && !labels.sex) || (byPopulation && !labels.population)) return full
    ranges.push({ range: line.range, labels })
  }

  if (ranges.length === 0) return full
  const options: ReferenceOption[] = ranges.map(({ range, labels }) => {
    const from = origin(labels)
    return from ? { refText: range, from } : { refText: range }
  })
  const [first] = ranges
  if (ranges.length === 1 && !first.labels.age && !first.labels.condition) {
    const [{ refText, from }] = options
    return from ? { refText, refFrom: from } : { refText }
  }
  return { ...full, refOptions: options }
}

/** Si la referencia separa por sexo y elegirlo cambia algo. */
export function dependsOnSex(refLines: string[], unit?: string): boolean {
  const plain = JSON.stringify(resolveReference(refLines, 'ninguno', unit))
  return (['hombres', 'mujeres'] as const).some((sex) => JSON.stringify(resolveReference(refLines, sex, unit)) !== plain)
}
