import { useState } from 'react'
import { formatInt } from '../../domain/food/numbers'
import { barText, type TrendBar, type TrendRange } from '../../domain/food/trend'
import { toDate } from '../../domain/food/days'
import { formatDayMonth } from '../../lib/format'

const month = (bar: TrendBar) => formatDayMonth(toDate(bar.from)).split(' ')[1]

/** Debajo de cada columna: el número del día o, en 3 meses, el mes donde empieza. */
function axisLabel(bars: TrendBar[], i: number, range: TrendRange): string {
  if (range === 'days') return String(toDate(bars[i].from).getDate())
  // el primer mes se nombra solo si no queda pegado al que sigue
  const starts = i === 0 ? month(bars[0]) === month(bars[1]) : month(bars[i]) !== month(bars[i - 1])
  return starts ? month(bars[i]) : ''
}

/** Los tramos seguidos con el mismo objetivo; donde no había, la línea se corta. */
function goalRuns(bars: TrendBar[]): Array<{ start: number; end: number; goal: number }> {
  const runs: Array<{ start: number; end: number; goal: number }> = []
  bars.forEach(({ goal }, i) => {
    if (goal === undefined) return
    const last = runs[runs.length - 1]
    if (last && last.end === i && last.goal === goal) last.end = i + 1
    else runs.push({ start: i, end: i + 1, goal })
  })
  return runs
}

/**
 * Una barra por día o por semana, sobre una escala que parte de 0 e incluye el objetivo. Las columnas entran todas a lo
 * ancho y se tocan en todo su alto, aunque queden más angostas que 44 px.
 */
export function CaloriesChart({ bars, range, labelledBy }: { bars: TrendBar[]; range: TrendRange; labelledBy: string }) {
  // por fecha y no por lugar: a la medianoche las barras se corren
  const [selected, setSelected] = useState<string>()
  const chosen = bars.find((bar) => bar.from === selected)
  const max = Math.max(...bars.flatMap((bar) => [bar.kcal ?? 0, bar.goal ?? 0]), 1)
  const x = (i: number) => `${(i / bars.length) * 100}%`

  return (
    <>
      {/* está siempre: un lector anuncia lo que aparece adentro. Guarda su renglón para que nada se corra */}
      <p role="status" className="m-0 min-h-[1.35em] text-sm font-semibold">{chosen && barText(chosen, range)}</p>
      <div className="relative">
        <ul aria-labelledby={labelledBy} className="m-0 flex list-none p-0">
          {bars.map((bar, i) => (
            <li key={bar.from} className="min-w-0 flex-1">
              <button
                type="button"
                aria-label={`${barText(bar, range)}${bar.goal === undefined ? '' : `, objetivo ${formatInt(bar.goal)}`}`}
                aria-pressed={bar.from === selected}
                onClick={() => setSelected(bar.from === selected ? undefined : bar.from)}
                className="flex w-full flex-col items-center rounded-md aria-pressed:bg-surface2"
              >
                <span className="flex h-44 w-full items-end justify-center">
                  {bar.noTotal ? (
                    // hueco: se anotó, pero no hay total; la rayita es "sin anotar"
                    <span data-testid="punto" className="mb-1 h-2.5 w-2.5 rounded-full border-2 border-accent" />
                  ) : bar.kcal === undefined ? (
                    <span className="h-[3px] w-[70%] max-w-[14px] bg-line2" />
                  ) : (
                    <span
                      data-testid="barra"
                      className={`w-[70%] max-w-[14px] rounded-t ${bar.isToday ? 'bg-accent/50' : 'bg-accent'}`}
                      // con un mínimo: un día muy bajo al lado de uno muy alto se sigue viendo
                      style={{ height: `${(bar.kcal / max) * 100}%`, minHeight: 4 }}
                    />
                  )}
                </span>
                <span className="h-6 whitespace-nowrap text-xs leading-6 text-muted">{axisLabel(bars, i, range)}</span>
              </button>
            </li>
          ))}
        </ul>
        <svg aria-hidden="true" className="pointer-events-none absolute left-0 top-0 h-44 w-full overflow-visible">
          {goalRuns(bars).map((run) => {
            const y = `${(1 - run.goal / max) * 100}%`
            return <line key={run.start} x1={x(run.start)} x2={x(run.end)} y1={y} y2={y} strokeWidth="2" strokeDasharray="5 3" className="stroke-power" />
          })}
        </svg>
      </div>
    </>
  )
}
