/**
 * La tabla cerrada de unidades y nombres equivalentes. Lo que no está acá no se convierte ni se equipara, y solo vale
 * para muestras de sangre y con el nombre completo.
 */
import type { CompareOptions } from './compare'
import { textKey, unitKey } from './keys'
import type { LabSample } from './types'

/** De una unidad a la unidad base del resultado: `base = valor * scale + offset`. */
type Scale = { scale: number; offset: number }
type Units = Array<[spellings: string[], scale: number, offset?: number]>

const MG_DL = ['mg/dL', 'mg%', 'mg/100 mL']
/** mg/dL y sus escrituras, más g/L (× 100 = mg/dL), contra mmol/L. */
const mmol = (factor: number): Units => [[MG_DL, factor], [['g/L'], factor * 100], [['mmol/L'], 1]]
/** Igual, pero con mg/L (× 0,1 = mg/dL), contra µmol/L. */
const umol = (factor: number): Units => [[MG_DL, factor], [['mg/L'], factor * 0.1], [['µmol/L'], 1]]
const COUNT: Units = [
  [['/mm³', '/µL'], 0.001],
  [['10³/µL', '10^3/µL', '10e3/µL', 'x10³/mm³', 'mil/mm³', 'miles/mm³', 'K/µL', '10⁹/L', 'G/L', '10^9/L', '10e9/L', 'x10⁹/L', 'x10^3/µL', 'x10³/µL'], 1],
]

const TABLE: Array<{ names: string[]; units: Units }> = [
  { names: ['Glucosa', 'Glucemia', 'Glucemia en ayunas'], units: mmol(0.05551) },
  { names: ['Colesterol total', 'Colesterolemia'], units: mmol(0.02586) },
  { names: ['Colesterol HDL', 'HDL colesterol', 'C-HDL', 'HDL'], units: mmol(0.02586) },
  { names: ['Colesterol LDL', 'LDL colesterol', 'C-LDL', 'LDL'], units: mmol(0.02586) },
  { names: ['Triglicéridos', 'Trigliceridemia'], units: mmol(0.01129) },
  { names: ['Urea', 'Uremia'], units: mmol(0.1665) },
  { names: ['Creatinina', 'Creatininemia'], units: umol(88.4) },
  { names: ['Ácido úrico', 'Uricemia'], units: umol(59.48) },
  { names: ['Hemoglobina'], units: [[['g/dL', 'g%', 'g/100 mL'], 10], [['g/L'], 1]] },
  { names: ['Leucocitos', 'Glóbulos blancos', 'Recuento de leucocitos', 'Recuento de glóbulos blancos'], units: COUNT },
  { names: ['Plaquetas', 'Recuento de plaquetas'], units: COUNT },
  { names: ['Ferritina', 'Ferritinemia'], units: [[['ng/mL', 'µg/L'], 1]] },
  { names: ['Hierro', 'Hierro sérico', 'Ferremia', 'Sideremia'], units: [[['µg/dL', 'µg%'], 0.1791], [['µmol/L'], 1]] },
  { names: ['25-hidroxivitamina D', '25-OH vitamina D', 'Vitamina D (25-OH)'], units: [[['ng/mL'], 2.496], [['nmol/L'], 1]] },
  { names: ['Vitamina B12', 'Cobalamina'], units: [[['pg/mL', 'ng/L'], 0.738], [['pmol/L'], 1]] },
  // "µU" no pasa por la equivalencia de micro de `unitKey`: van las tres escrituras
  { names: ['TSH', 'Tirotrofina', 'TSH ultrasensible'], units: [[['µUI/mL', 'µU/mL', 'uU/mL', 'mcU/mL', 'mUI/L', 'mU/L'], 1]] },
  { names: ['HbA1c', 'Hemoglobina glicosilada', 'Hemoglobina glicada', 'Hemoglobina A1c'], units: [[['%'], 1], [['mmol/mol'], 0.09148, 2.152]] },
]

/** Sin contar mayúsculas, acentos, espacios ni guiones. */
const nameOf = (name: string) => textKey(name).replace(/[-‐-―−]/g, '')

const ENTRIES = new Map(
  TABLE.flatMap(({ names, units }) => {
    const entry = {
      key: `=${nameOf(names[0])}`,
      units: new Map<string, Scale>(
        units.flatMap(([spellings, scale, offset = 0]) => spellings.map((unit) => [unitKey(unit), { scale, offset }] as const)),
      ),
    }
    return names.map((name) => [nameOf(name), entry] as const)
  }),
)

const entryOf = (name: string, sample: LabSample) => (sample === 'sangre' ? ENTRIES.get(nameOf(name)) : undefined)

/** La misma clave para los nombres equivalentes; el resto queda como figura. */
export const canonicalName = (name: string, sample: LabSample): string => entryOf(name, sample)?.key ?? name

/**
 * Cuántos decimales sostiene lo convertido: los que dan la misma resolución que el origen, con 2 o 3 cifras
 * significativas. Entre unidades que valen lo mismo, los del origen.
 */
function decimalsFor(result: number, decimals: number, ratio: number): number {
  if (Math.abs(ratio - 1) < 1e-9) return decimals
  const resolution = Math.round(decimals - Math.log10(ratio))
  if (result === 0) return Math.max(0, resolution)
  const magnitude = Math.floor(Math.log10(Math.abs(result)))
  return Math.max(0, 1 - magnitude, Math.min(resolution, 2 - magnitude))
}

type Input = Parameters<NonNullable<CompareOptions['convert']>>[0]

/** `value` va sin redondear; `decimals` es con cuántos mostrarlo. */
export function convertUnit({ name, sample, value, decimals, from, to }: Input): { value: number; decimals: number } | null {
  const units = entryOf(name, sample)?.units
  const source = units?.get(unitKey(from))
  const target = units?.get(unitKey(to))
  if (!source || !target) return null
  const result = source === target ? value : (value * source.scale + source.offset - target.offset) / target.scale
  const written = decimals ?? String(value).split('.')[1]?.length ?? 0
  return { value: result, decimals: decimalsFor(result, written, source.scale / target.scale) }
}

/** Lo que usan todas las comparaciones de la app. */
export const labCompare: CompareOptions = { nameKey: canonicalName, convert: convertUnit }
