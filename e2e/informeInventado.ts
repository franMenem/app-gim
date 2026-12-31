/*
 * Un informe de laboratorio inventado, con la geometría de `testPages`: los casos de "Para mirar", dos repetidos
 * idénticos, referencias por sexo y relleno hasta `total` resultados. Ningún dato es real.
 */
import * as t from '../src/domain/labs/pdf/testPages'
import type { PdfPage, PdfText } from '../src/domain/labs/pdf/types'

const DAY = '15/12/2026'
const FIRST = 223
const BOTTOM = 790

/** Algo que ocupa `height` puntos de alto. */
type Block = { height: number; at(y: number): PdfText[] }

const sector = (name: string): Block => ({ height: 18, at: (y) => [t.sector(name, y)] })
const study = (name: string): Block => ({ height: 22, at: (y) => [t.study(name, y)] })
const row = (name: string, value: string, options: { unit?: string; ref?: string | string[] } = {}, second?: string): Block => ({
  height: second ? 34 : typeof options.ref === 'object' ? 16 + options.ref.length * 9.1 : 26,
  at: (y) => [...t.row(name, value, y, options), ...(second ? [t.value(second, y + 13)] : [])],
})
const otherDay: Block = {
  height: 18,
  at: (y) => [t.text('RESULTADO MODIFICADO "HEMOGRAMA". FECHA MUESTRA: 09/12/2026', 21, y)],
}

/** Cuántos resultados quedan de lo fijo, sin contar el relleno: el repetido idéntico se junta. */
const FIXED = 14

export function inventedReport(total = 102): PdfPage[] {
  const filler = total - FIXED
  const blocks: Block[] = [
    sector('HEMATOLOGIA'),
    study('Hemograma'),
    row('Hematíes', '4.98', { unit: 'mill/mm³', ref: '4.5 - 5.9' }),
    row('Hemoglobina', '14.6', { unit: 'g/dl', ref: '12.5 - 17.5' }),
    row('Hematocrito', '43.8', { unit: '%', ref: '40 - 52' }),
    otherDay,
    sector('QUIMICA CLINICA'),
    study('Hepatograma'),
    row('GOT (AST)', '24', { unit: 'UI/l', ref: 'Hasta 40' }),
    row('GPT (ALT)', '31', { unit: 'UI/l', ref: ['Hombres: hasta 57', 'Mujeres: hasta 48'] }),
    row('Fosfatasa alcalina', '84', { unit: 'UI/l', ref: '40 - 129' }),
    study('Perfil óseo'),
    row('Fosfatasa alcalina', '91', { unit: 'UI/l', ref: '35 - 105' }),
    study('Perfil lipídico'),
    row('Colesterol HDL', '52', { unit: 'mg/dl', ref: 'mayor o igual a 47' }),
    row('Triglicéridos', '128', { unit: 'mg/dl', ref: ['Matinal: Hasta 163', 'Vespertino: Hasta 187'] }),
    study('Metabolismo del hierro'),
    row('Hierro', '92', { unit: 'ug/dl', ref: '60 - 160' }),
    study('Ferremia de control'),
    row('Hierro', '92', { unit: 'ug/dl', ref: '60 - 160' }),
    sector('ENDOCRINOLOGIA'),
    study('Cortisol'),
    row('Cortisol', '12.4', { unit: 'µg/dl', ref: '6 - 18' }, 'Matinal'),
    ...(filler > 0 ? [sector('QUIMICA ESPECIAL'), study('Panel de ejemplo')] : []),
    ...Array.from({ length: Math.max(filler, 0) }, (_, i) =>
      row(`Analito ${String(i + 1).padStart(2, '0')}`, String(i + 1), { unit: 'U/L', ref: 'hasta 230' })),
    sector('ORINAS'),
    study('Orina completa'),
    row('Densidad', '1.021', { ref: '1.005 - 1.030' }),
    row('Proteínas', 'No contiene', { ref: 'No contiene' }),
    row('Leucocitos', '0-2/Campo', { ref: 'Hasta 5/Campo' }),
  ]

  const bodies: PdfText[][] = [[]]
  let y = FIRST
  for (const block of blocks) {
    if (y + block.height > BOTTOM) {
      bodies.push([])
      y = FIRST + 46
    }
    bodies[bodies.length - 1].push(...block.at(y))
    y += block.height
  }
  return bodies.map((body, i) => t.page(body, i + 1, bodies.length, `${DAY} 08:00:00`))
}
