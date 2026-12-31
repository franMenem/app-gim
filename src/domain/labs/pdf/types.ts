/** What goes in and what comes out when reading a lab report from a PDF. pdf.js is not known here. */
import type { LabResult, LabSample } from '../types'

/** A text of a page, in points: `x` from the left, `y` the baseline from the top, `size` the font size. */
export interface PdfText {
  str: string
  x: number
  y: number
  size: number
  width: number
}

export type PdfPage = PdfText[]

export type SexChoice = 'hombres' | 'mujeres' | 'ninguno'

/** Why nothing was loaded. It never carries text from the PDF. */
export type PdfRejectReason =
  | 'no-text' // no text at all
  | 'columns' // the column headings are missing or are somewhere else
  | 'footer' // the footer is missing or the pages do not add up
  | 'date' // no valid date, or different between pages
  | 'stray-text' // a text is left over
  | 'glued' // two columns in a single text
  | 'row' // an incomplete or ambiguous row
  | 'row-count' // none, or more than the limit
  | 'limit' // a text exceeds the app's limit

/** What needs to be looked at in a row. */
export type PdfWarning =
  | { kind: 'sample-date'; day: string } // the lab states a sample from another date
  | { kind: 'second-line'; text: string } // second line of the result
  // another row with the same name: `of` is what they share, and `same`, that they were not merged though nothing
  // differs
  | { kind: 'repeated'; of: string; same?: boolean }
  | { kind: 'sample-unknown' } // unrecognized sample, or urine in another section

export interface ReferenceOption {
  refText: string
  /** Which group it came from: "Hombres, 20 a 39 años". */
  from?: string
}

/** Which reference is saved for a choice of sex. */
export interface ResolvedReference {
  refText?: string
  refFrom?: string
  /** One has to be chosen; meanwhile, `refText` is the full text and nothing is compared. */
  refOptions?: ReferenceOption[]
}

/** A row that was read, with the reference still unresolved. */
export interface PdfRow {
  name: string
  sample: LabSample
  valueText: string
  unit?: string
  /** The printed lines, already with a decimal comma. */
  refLines: string[]
  study: string
  warnings: PdfWarning[]
}

export interface PdfReading {
  day: string
  /** How many rows the PDF has, before merging duplicates. */
  read: number
  /** The name of each repeated, identical row that was merged. */
  merged: string[]
  /** Some reference depends on sex. */
  needsSex: boolean
  rows: PdfRow[]
}

export type PdfReadResult =
  | { ok: true; reading: PdfReading }
  | { ok: false; reason: PdfRejectReason; page?: number }

/** The extra fields of a draft row; they are not saved with the lab report. */
export interface PdfRowExtras {
  study?: string
  warnings?: PdfWarning[]
  refFrom?: string
  refOptions?: ReferenceOption[]
  /** What was chosen among the options (-1: do not compare) and the full text, to be able to change it. */
  refChoice?: number
  refFull?: string
}

export type PdfDraftRow = LabResult & PdfRowExtras

/** What the entry screen knows about the PDF; it is not saved either. */
export interface PdfDraftInfo {
  read: number
  /** How many there were when reading finished, the "Leí N": it does not change on deleting or adding. */
  loaded: number
  merged: string[]
}

export interface PdfDraft {
  day: string
  source: 'pdf'
  results: PdfDraftRow[]
  /** Only if it had to be asked. */
  sex?: SexChoice
  pdf: PdfDraftInfo
}
