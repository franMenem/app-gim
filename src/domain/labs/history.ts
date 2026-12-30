/** Un resultado a través de todos los análisis, para verlo en el tiempo. */
import { textKey, unitKey } from './keys'
import { parseValue } from './numbers'
import { evaluate, type LabStatus } from './status'
import type { LabReport, LabResult } from './types'
import { canonicalName, convertUnit } from './units'

export interface Measurement {
  report: LabReport
  result: LabResult
  /** Con su propia referencia y en su unidad. */
  status: LabStatus
  /** El valor en la unidad del resultado que se mira; solo lo que va al gráfico. */
  point?: { value: number; decimals: number }
  /** Si está en otra unidad y la tabla la convierte. */
  converted?: { value: number; decimals: number; unit: string }
  /** En ese análisis hay varios y ninguno es claramente este: no va al gráfico. */
  repeated: boolean
}

const keyOf = ({ name, sample }: LabResult) => `${textKey(canonicalName(name, sample))}|${sample}`

/** Del más viejo al más nuevo. */
export function measurements(reports: LabReport[], target: LabResult): Measurement[] {
  const key = keyOf(target)
  const sameUnit = (r: LabResult) => unitKey(r.unit) === unitKey(target.unit)
  return [...reports]
    .sort((a, b) => `${a.day}|${a.createdAt}`.localeCompare(`${b.day}|${b.createdAt}`))
    .flatMap((report) => {
      const matches = report.results.filter((r) => keyOf(r) === key)
      // como al comparar: con repetidos, el de la misma unidad, y si no hay uno solo, ninguno
      const candidates = matches.length > 1 ? matches.filter(sameUnit) : matches
      const chosen = candidates.length === 1 ? candidates[0] : undefined
      return matches.map((result): Measurement => {
        const value = parseValue(result.valueText)
        let converted: Measurement['converted']
        if (value.kind === 'number' && !sameUnit(result) && result.unit && target.unit) {
          const found = convertUnit({
            name: result.name, sample: result.sample, value: value.value, decimals: value.decimals,
            from: result.unit, to: target.unit,
          })
          if (found) converted = { ...found, unit: target.unit }
        }
        const plotted = value.kind === 'number' && sameUnit(result)
          ? { value: value.value, decimals: value.decimals }
          : converted && { value: converted.value, decimals: converted.decimals }
        return {
          report,
          result,
          status: evaluate(result),
          ...(plotted && result === chosen ? { point: plotted } : {}),
          ...(converted ? { converted } : {}),
          repeated: matches.length > 1 && result !== chosen,
        }
      })
    })
}
