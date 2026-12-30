/** Las preguntas para la consulta: plantillas fijas a partir de lo marcado. Ninguna dice qué tan importante es algo. */
import { compareResult } from './compare'
import { shownValue } from './format'
import { evaluate, groupOf, sortResults } from './status'
import type { LabReport, LabResult } from './types'
import { labCompare } from './units'

const nameOf = ({ name, sample }: LabResult) => (sample === 'sangre' ? name : `${name} (${sample})`)
const capitalized = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

export function questions(report: LabReport, reports: LabReport[]): string[] {
  const list = sortResults(report.results).flatMap((result) => {
    const status = evaluate(result)
    const group = groupOf(status)
    const found: string[] = []
    if (group === 'outside') {
      found.push(`¿Qué significa en mi caso que ${nameOf(result)} esté por ${status === 'above' ? 'encima' : 'debajo'} del rango de este laboratorio?`)
    }
    if (group === 'compare') {
      const value = [shownValue(result.valueText), result.unit].filter(Boolean).join(' ')
      found.push(`¿Cómo leo ${nameOf(result)} ${value} con la referencia de este laboratorio?`)
    }
    const before = compareResult(report, result, reports, labCompare)?.previousGroup
    if ((before === 'within' && group === 'outside') || (before === 'outside' && group === 'within')) {
      found.push(`${capitalized(nameOf(result))} antes estaba ${before === 'within' ? 'dentro' : 'fuera'} del rango. ¿Importa el cambio?`)
    }
    return found
  })
  return [...new Set([
    ...list,
    '¿Hace falta repetir algo? ¿Cuándo?',
    '¿Algo que tomo o que hice antes de la extracción pudo influir?',
  ])]
}

/** El texto que se copia o se comparte. */
export function questionsText(chosen: string[], own: string): string {
  return [...chosen, ...(own.trim() ? [own.trim()] : [])].map((question) => `- ${question}`).join('\n')
}
