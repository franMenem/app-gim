export function exerciseKey(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

export type ParsedReps =
  | { kind: 'reps'; value: number }
  | { kind: 'time'; seconds: number }
  | { kind: 'none' }

const TIME = /^(\d+)\s*(seg|s|min)(?![\p{L}\d])/iu
const LEADING_NUMBER = /^(\d+)/

export function parseReps(reps: string): ParsedReps {
  const text = reps.trim()
  const time = TIME.exec(text)
  if (time) {
    const amount = Number(time[1])
    return { kind: 'time', seconds: time[2].toLowerCase() === 'min' ? amount * 60 : amount }
  }
  const leading = LEADING_NUMBER.exec(text)
  if (leading) return { kind: 'reps', value: Number(leading[1]) }
  return { kind: 'none' }
}

export function parseWeight(input: string): number | undefined | 'invalid' {
  const text = input.trim()
  if (text === '') return undefined
  const normalized = text.replace(',', '.')
  if (!/^\d+(\.\d+)?$/.test(normalized)) return 'invalid'
  return Number(normalized)
}

export function formatWeight(kg: number): string {
  return String(kg).replace('.', ',')
}
