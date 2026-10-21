import type { SetLog } from './types'

export type SessionSummary = { sessionId: string; date: string; topWeightKg?: number; sets: SetLog[] }
export type HistorySummary = { last?: SessionSummary; monthAgo?: SessionSummary; sessions: SessionSummary[];
  points: Array<{ date: string; value: number; unit: 'kg' | 'reps' | 's' }> }

const DAY_MS = 24 * 60 * 60 * 1000
const MIN_AGE_DAYS = 15
const TARGET_AGE_DAYS = 30
const MAX_POINTS = 12

function maxOf(values: Array<number | undefined>): number | undefined {
  const defined = values.filter((v): v is number => v !== undefined)
  return defined.length ? Math.max(...defined) : undefined
}

/** Resume los registros de un ejercicio (todas sus sesiones) para la pantalla Historial. */
export function summarizeHistory(logs: SetLog[], now: Date): HistorySummary {
  const bySession = new Map<string, SetLog[]>()
  for (const log of logs) bySession.set(log.sessionId, [...(bySession.get(log.sessionId) ?? []), log])

  const sessions: SessionSummary[] = [...bySession.entries()].map(([sessionId, sessionLogs]) => {
    const sets = [...sessionLogs].sort((a, b) => a.setNumber - b.setNumber || a.doneAt.localeCompare(b.doneAt))
    const date = sessionLogs.reduce((min, l) => (Date.parse(l.doneAt) < Date.parse(min) ? l.doneAt : min), sessionLogs[0].doneAt)
    return { sessionId, date, topWeightKg: maxOf(sets.map((s) => s.weightKg)), sets }
  }).sort((a, b) => Date.parse(b.date) - Date.parse(a.date))

  const target = now.getTime() - TARGET_AGE_DAYS * DAY_MS
  const eligible = sessions.filter((s) => now.getTime() - Date.parse(s.date) >= MIN_AGE_DAYS * DAY_MS)
  const monthAgo = eligible.reduce<SessionSummary | undefined>(
    (best, s) => (!best || Math.abs(Date.parse(s.date) - target) < Math.abs(Date.parse(best.date) - target) ? s : best), undefined)

  // Una sola unidad para todo el gráfico: kg si alguna vez se registró peso; si no, repeticiones; si no, segundos.
  const has = (pick: (l: SetLog) => number | undefined) => logs.some((l) => pick(l) !== undefined)
  const [unit, valueOf]: ['kg' | 'reps' | 's', (s: SessionSummary) => number | undefined] = has((l) => l.weightKg)
    ? ['kg', (s) => s.topWeightKg]
    : has((l) => l.reps)
      ? ['reps', (s) => maxOf(s.sets.map((l) => l.reps))]
      : ['s', (s) => maxOf(s.sets.map((l) => l.durationSeconds))]

  const points = sessions.flatMap((s) => { const value = valueOf(s); return value === undefined ? [] : [{ date: s.date, value, unit }] })
    .slice(0, MAX_POINTS).reverse()

  return { last: sessions[0], monthAgo, sessions, points }
}
