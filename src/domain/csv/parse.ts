import Papa from 'papaparse'
import { hasUnreadPercent, stepsNotice } from '../load'
import { formatWeight } from '../text'
import type { Alternative, ItemDraft, RoutineDraft } from '../types'
import { CSV_COLUMNS } from './columns'

export type CsvError = { row?: number; column?: string; message: string }
export type ParseResult =
  | { ok: true; draft: RoutineDraft; warnings: string[] }
  | { ok: false; errors: CsvError[] }

const NO_EXERCISES: CsvError = { message: 'El archivo no tiene ejercicios.' }

/** Elige `;` o `,` mirando solo la primera línea (la de encabezados), fuera de comillas. */
function detectDelimiter(text: string): ',' | ';' {
  let commas = 0
  let semicolons = 0
  let inQuotes = false
  for (const ch of text) {
    if (ch === '"') inQuotes = !inQuotes
    else if (!inQuotes && (ch === '\n' || ch === '\r')) break
    else if (!inQuotes && ch === ',') commas++
    else if (!inQuotes && ch === ';') semicolons++
  }
  return semicolons > commas ? ';' : ','
}

function parseAlternatives(value: string): Alternative[] {
  const result: Alternative[] = []
  for (const part of value.split('|')) {
    const separator = part.indexOf('::')
    const name = (separator === -1 ? part : part.slice(0, separator)).trim()
    if (!name) continue
    const note = separator === -1 ? '' : part.slice(separator + 2).trim()
    result.push(note ? { name, note } : { name })
  }
  return result
}

/** Una planilla guarda "0.75" cuando se tipea 75% en una celda. */
const BARE_NUMBER = /^\d*[.,]?\d+$/
const MAX_AS_FRACTION = 1.2

/** Avisos sobre porcentajes mal ubicados o mal escritos: no frenan la importación. */
function percentWarnings(load: string, reps: string, sets: number): string[] {
  const warnings = stepsNotice(load, sets)
  if (hasUnreadPercent(load)) warnings.push(`No entendí el porcentaje de "${load}". Se muestra como texto.`)
  if (reps.includes('%')) warnings.push('El porcentaje va en la columna carga.')
  const value = BARE_NUMBER.test(load) ? Number(load.replace(',', '.')) : 0
  if (value > 0 && value <= MAX_AS_FRACTION) {
    warnings.push(`"${load}" parece un porcentaje: escribilo como ${formatWeight(Math.round(value * 10_000) / 100)}%.`)
  }
  return warnings
}

export function parseRoutineCsv(text: string): ParseResult {
  const clean = text.replace(/^﻿/, '')
  const parsed = Papa.parse<string[]>(clean, { delimiter: detectDelimiter(clean), skipEmptyLines: false })

  if (parsed.errors.some((e) => e.type === 'Quotes')) {
    return { ok: false, errors: [{ message: 'El archivo tiene comillas sin cerrar.' }] }
  }

  // Se conserva el índice original de cada fila para numerar como una planilla (encabezado = fila 1).
  const records = parsed.data
    .map((cells, index) => ({ cells: cells.map((c) => (c ?? '').trim()), rowNumber: index + 1 }))
    .filter((r) => r.cells.some((c) => c !== ''))

  if (records.length === 0) return { ok: false, errors: [NO_EXERCISES] }

  const headerCells = records[0].cells
  const columnIndex = new Map<string, number>()
  headerCells.forEach((cell, i) => {
    const name = cell.toLowerCase()
    if (name && !columnIndex.has(name)) columnIndex.set(name, i)
  })

  const missing = CSV_COLUMNS.filter((c) => c.required && !columnIndex.has(c.name))
  if (missing.length > 0) {
    return { ok: false, errors: missing.map((c) => ({ message: `Al archivo le falta la columna "${c.name}".` })) }
  }

  const known = new Set(CSV_COLUMNS.map((c) => c.name))
  const warnings = headerCells
    .filter((cell) => cell !== '' && !known.has(cell.toLowerCase()))
    .map((cell) => `Se ignoró la columna "${cell}".`)

  const dataRows = records.slice(1)
  if (dataRows.length === 0) return { ok: false, errors: [NO_EXERCISES] }

  const errors: CsvError[] = []
  type DayAcc = { name: string; title?: string; notice?: string; items: ItemDraft[]; lastGroup?: string; seenGroups: Set<string> }
  const days = new Map<string, DayAcc>()

  for (const { cells, rowNumber } of dataRows) {
    const get = (column: string): string => {
      const i = columnIndex.get(column)
      return i === undefined ? '' : (cells[i] ?? '')
    }
    const rowErrors: CsvError[] = []
    const addError = (column: string, detail: string) =>
      rowErrors.push({ row: rowNumber, column, message: `Fila ${rowNumber} · ${detail}` })

    for (const column of ['dia', 'bloque', 'ejercicio', 'reps']) {
      if (!get(column)) addError(column, `falta ${column}.`)
    }

    let sets = 0
    const rawSets = get('series')
    if (!rawSets) addError('series', 'falta series.')
    else if (!/^\d+$/.test(rawSets) || Number(rawSets) < 1) {
      addError('series', `series tiene que ser un número entero mayor que 0 y dice "${rawSets}".`)
    } else sets = Number(rawSets)

    let restSeconds: number | undefined
    const rawRest = get('descanso_seg')
    if (rawRest) {
      if (!/^\d+$/.test(rawRest)) {
        addError('descanso_seg', `descanso_seg tiene que ser un número entero de 0 o más y dice "${rawRest}".`)
      } else restSeconds = Number(rawRest)
    }

    const dayName = get('dia')
    const groupKey = get('grupo')
    if (dayName && groupKey) {
      const day = days.get(dayName)
      if (day && day.seenGroups.has(groupKey) && day.lastGroup !== groupKey) {
        addError('grupo', `el grupo "${groupKey}" tiene que ir en filas seguidas.`)
      }
    }

    errors.push(...rowErrors)
    if (!dayName) continue

    let day = days.get(dayName)
    if (!day) {
      day = { name: dayName, items: [], seenGroups: new Set() }
      days.set(dayName, day)
    }
    day.title ??= get('titulo_dia') || undefined
    day.notice ??= get('aviso_dia') || undefined
    day.lastGroup = groupKey || undefined
    if (groupKey) day.seenGroups.add(groupKey)

    if (rowErrors.length > 0) continue
    warnings.push(...percentWarnings(get('carga'), get('reps'), sets).map((detail) => `Fila ${rowNumber} · ${detail}`))

    const item: ItemDraft = { block: get('bloque'), name: get('ejercicio'), sets, reps: get('reps'), alternatives: parseAlternatives(get('alternativas')) }
    const tempo = get('tempo')
    const targetLoad = get('carga')
    const notes = get('notas')
    if (tempo) item.tempo = tempo
    if (targetLoad) item.targetLoad = targetLoad
    if (restSeconds !== undefined) item.restSeconds = restSeconds
    if (groupKey) item.groupKey = groupKey
    if (notes) item.notes = notes
    day.items.push(item)
  }

  if (errors.length > 0) return { ok: false, errors }

  const draft: RoutineDraft = {
    days: [...days.values()].map(({ name, title, notice, items }) => ({
      name,
      ...(title ? { title } : {}),
      ...(notice ? { notice } : {}),
      items,
    })),
  }
  return { ok: true, draft, warnings }
}
