/** Lo que entra y lo que sale al leer un análisis desde un PDF. Acá no se conoce pdf.js. */
import type { LabResult, LabSample } from '../types'

/** Un texto de una página, en puntos: `x` desde la izquierda, `y` la línea de base desde arriba, `size` la letra. */
export interface PdfText {
  str: string
  x: number
  y: number
  size: number
  width: number
}

export type PdfPage = PdfText[]

export type SexChoice = 'hombres' | 'mujeres' | 'ninguno'

/** Por qué no se cargó nada. Nunca lleva texto del PDF. */
export type PdfRejectReason =
  | 'no-text' // ningún texto
  | 'columns' // faltan los títulos de columna o están en otro lugar
  | 'footer' // falta el pie o las páginas no cierran
  | 'date' // sin fecha válida, o distinta entre páginas
  | 'stray-text' // sobra un texto
  | 'glued' // dos columnas en un solo texto
  | 'row' // un renglón incompleto o ambiguo
  | 'row-count' // ninguno o más que el límite
  | 'limit' // un texto pasa el límite de la app

/** Lo que hay que mirar de un renglón. */
export type PdfWarning =
  | { kind: 'sample-date'; day: string } // el laboratorio indica muestra de otra fecha
  | { kind: 'second-line'; text: string } // segunda línea del resultado
  // otro renglón con el mismo nombre: `of` es lo que comparten, y `same` que no se juntaron aunque nada difiera
  | { kind: 'repeated'; of: string; same?: boolean }
  | { kind: 'sample-unknown' } // muestra sin reconocer, u orina en otro sector

export interface ReferenceOption {
  refText: string
  /** De qué grupo salió: "Hombres, 20 a 39 años". */
  from?: string
}

/** Qué referencia se guarda para una elección de sexo. */
export interface ResolvedReference {
  refText?: string
  refFrom?: string
  /** Hay que elegir uno; mientras, `refText` es el texto completo y no se compara. */
  refOptions?: ReferenceOption[]
}

/** Un renglón leído, con la referencia todavía sin resolver. */
export interface PdfRow {
  name: string
  sample: LabSample
  valueText: string
  unit?: string
  /** Las líneas impresas, ya con coma decimal. */
  refLines: string[]
  study: string
  warnings: PdfWarning[]
}

export interface PdfReading {
  day: string
  /** Cuántos renglones tiene el PDF, antes de juntar repetidos. */
  read: number
  /** El nombre de cada renglón repetido e idéntico que se juntó. */
  merged: string[]
  /** Alguna referencia depende del sexo. */
  needsSex: boolean
  rows: PdfRow[]
}

export type PdfReadResult =
  | { ok: true; reading: PdfReading }
  | { ok: false; reason: PdfRejectReason; page?: number }

/** Los campos de más de un renglón del borrador; no se guardan con el análisis. */
export interface PdfRowExtras {
  study?: string
  warnings?: PdfWarning[]
  refFrom?: string
  refOptions?: ReferenceOption[]
  /** Lo que se eligió entre las opciones (-1: no comparar) y el texto completo, para poder cambiarlo. */
  refChoice?: number
  refFull?: string
}

export type PdfDraftRow = LabResult & PdfRowExtras

/** Lo que la carga sabe del PDF; tampoco se guarda. */
export interface PdfDraftInfo {
  read: number
  /** Cuántos quedaron al terminar de leer, el "Leí N": no cambia al borrar o agregar. */
  loaded: number
  merged: string[]
}

export interface PdfDraft {
  day: string
  source: 'pdf'
  results: PdfDraftRow[]
  /** Solo si hubo que preguntarlo. */
  sex?: SexChoice
  pdf: PdfDraftInfo
}
