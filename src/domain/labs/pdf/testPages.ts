/**
 * Páginas inventadas con la geometría que entrega pdf.js: posición de la línea de base, letra de 9 en los títulos y de 8
 * en los renglones, y la referencia partida en palabras, medio punto más arriba que su renglón.
 */
import type { PdfPage, PdfText } from './types'

export const text = (str: string, x: number, y: number, size = 8, width = str.length * 4): PdfText => ({ str, x, y, size, width })

export const sector = (name: string, y: number) => text(name, 24.4, y, 9)
export const study = (name: string, y: number) => text(name, 27.7, y, 9)
export const name = (str: string, y: number) => text(str, 28.3, y)
export const value = (str: string, y: number) => text(str, 250.7, y)
export const unit = (str: string, y: number) => text(str, 332.1, y)
export const method = (y: number) => [text('Método:', 28.3, y, 8, 27), text('Inventado', 63.9, y)]

/** Una línea de referencia: una palabra por texto, como llega de pdf.js. `y` es la altura del renglón. */
export function refLine(line: string, y: number, x = 367.9): PdfText[] {
  let at = x
  return line.split(' ').map((word) => {
    const item = text(word, at, y - 0.5, 8, word.length * 4.8)
    at += item.width + 4.8
    return item
  })
}

export function row(label: string, result: string, y: number, options: { unit?: string; ref?: string | string[] } = {}): PdfText[] {
  const lines = typeof options.ref === 'string' ? [options.ref] : (options.ref ?? [])
  return [
    name(label, y), value(result, y),
    ...(options.unit ? [unit(options.unit, y)] : []),
    ...lines.flatMap((line, index) => refLine(line, y + index * 9.1)),
  ]
}

export const columnTitles = (): PdfText[] => [
  text('Resultado', 246.4, 202.8, 10), text('Unidad', 326.4, 202.8, 10), text('Valor de referencia', 369.1, 202.8, 10),
  text('SECTOR/ESTUDIO', 48, 203.5, 10),
]

export const footer = (n: number, total: number): PdfText[] => [
  text(`Página Page ${n} de ${total}`, 449.9, 828.4, 7), text('Fecha de Impresion: 05/03/2020 10:00:00', 44.6, 828.4, 7),
]

export const header = (day = '01/03/2020 08:00:00'): PdfText[] => [
  text('Nombre Inventado', 120.8, 113.1, 10), text('FECHA/HORA:', 21.5, 169.8, 10), text(day, 120.8, 169.8, 10),
  text('INVENTADO', 375.9, 169.8, 10),
]

export const page = (body: PdfText[], n = 1, total = 1, day?: string): PdfPage =>
  [...header(day), ...columnTitles(), ...body, ...footer(n, total)]

/** Varias páginas numeradas. */
export const pages = (...bodies: PdfText[][]): PdfPage[] => bodies.map((body, index) => page(body, index + 1, bodies.length))

/** Una página con un sector, un estudio y los renglones que se le pasen (desde la altura 269). */
export const simple = (...rows: PdfText[][]): PdfPage[] => pages([sector('QUIMICA CLINICA', 223), study('PANEL INVENTADO', 241), ...rows.flat()])
