import Papa from 'papaparse'
import type { Alternative, RoutineTree } from '../types'
import { CSV_COLUMNS } from './columns'

function formatAlternatives(alternatives: Alternative[]): string {
  return alternatives.map((a) => (a.note ? `${a.name} :: ${a.note}` : a.name)).join(' | ')
}

export function exportRoutineCsv(tree: RoutineTree): string {
  const fields = CSV_COLUMNS.map((c) => c.name)
  const data: string[][] = []

  for (const day of [...tree.days].sort((a, b) => a.position - b.position)) {
    const items = [...day.items].sort((a, b) => a.position - b.position)
    items.forEach((item, index) => {
      const first = index === 0
      data.push([
        day.name,
        first ? (day.title ?? '') : '',
        first ? (day.notice ?? '') : '',
        item.block,
        item.name,
        String(item.sets),
        item.reps,
        item.tempo ?? '',
        item.targetLoad ?? '',
        item.restSeconds === undefined ? '' : String(item.restSeconds),
        item.groupKey ?? '',
        item.notes ?? '',
        formatAlternatives(item.alternatives),
      ])
    })
  }

  return '﻿' + Papa.unparse({ fields, data }, { delimiter: ',', newline: '\r\n', quotes: false })
}
