/** One result across all the lab reports, to see it over time. */
import { textKey, unitKey } from './keys'
import { parseValue } from './numbers'
import { evaluate, type LabStatus } from './status'
import type { LabReport, LabResult } from './types'
import { canonicalName, convertUnit } from './units'

export interface Measurement {
  report: LabReport
  result: LabResult
  /** With its own reference and in its own unit. */
  status: LabStatus
  /** The value in the unit of the result being viewed; only what goes into the chart. */
  point?: { value: number; decimals: number }
  /** Whether it is in another unit and the table converts it. */
  converted?: { value: number; decimals: number; unit: string }
  /** That report has several and none is clearly this one: it does not go into the chart. */
  repeated: boolean
}

const keyOf = ({ name, sample }: LabResult) => `${textKey(canonicalName(name, sample))}|${sample}`

/** From oldest to newest. */
export function measurements(reports: LabReport[], target: LabResult): Measurement[] {
  const key = keyOf(target)
  const sameUnit = (r: LabResult) => unitKey(r.unit) === unitKey(target.unit)
  return [...reports]
    .sort((a, b) => `${a.day}|${a.createdAt}`.localeCompare(`${b.day}|${b.createdAt}`))
    .flatMap((report) => {
      const matches = report.results.filter((r) => keyOf(r) === key)
      // as when comparing: with duplicates, the one with the same unit, and if there is not exactly one, none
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
