/*
 * Escribe a mano un PDF con las páginas inventadas de `testPages`: cada texto en su posición, con Helvetica. Alcanza
 * para que pdf.js devuelva la geometría que espera el lector.
 */
import type { PdfPage, PdfText } from '../src/domain/labs/pdf/types'

const HEIGHT = 842

const escaped = (str: string) => str.replace(/[\\()]/g, '\\$&')

const draw = ({ str, x, y, size }: PdfText) => `BT /F1 ${size} Tf 1 0 0 1 ${x} ${(HEIGHT - y).toFixed(2)} Tm (${escaped(str)}) Tj ET`

export function pdfFrom(pages: PdfPage[]): Buffer {
  // 1: catálogo, 2: páginas, 3: letra; después, por cada página, ella y su contenido
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${4 + i * 2} 0 R`).join(' ')}] >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    ...pages.flatMap((page, i) => {
      const content = page.map(draw).join('\n')
      return [
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 ${HEIGHT}] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`,
        `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
      ]
    }),
  ]
  // un byte por letra (latin1), así los largos del texto son las posiciones en el archivo
  let pdf = '%PDF-1.7\n'
  const offsets = objects.map((body, i) => {
    const at = pdf.length
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`
    return at
  })
  const xref = pdf.length
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
    + offsets.map((at) => `${String(at).padStart(10, '0')} 00000 n \n`).join('')
    + `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return Buffer.from(pdf, 'latin1')
}
