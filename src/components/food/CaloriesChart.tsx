import { useState } from 'react'
import { formatInt } from '../../domain/food/numbers'
import { barText, type TrendBar, type TrendRange } from '../../domain/food/trend'
import { toDate } from '../../domain/food/days'
import { formatDayMonth } from '../../lib/format'

const month = (bar: TrendBar) => formatDayMonth(toDate(bar.from)).split(' ')[1]

/** Under each column: the day number or, in 3 months, the month where it starts. */
function axisLabel(bars: TrendBar[], i: number, range: TrendRange): string {
  if (range === 'days') return String(toDate(bars[i].from).getDate())
  // the first month is named only if it does not end up right next to the following one
  const starts = i === 0 ? month(bars[0]) === month(bars[1]) : month(bars[i]) !== month(bars[i - 1])
  return starts ? month(bars[i]) : ''
}

/** The consecutive stretches with the same goal; where there was none, the line is broken. */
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
 * One bar per day or per week, on a scale that starts at 0 and includes the goal. All columns fit across the width and
 * are tappable over their whole height, even if they end up narrower than 44 px.
 */
export function CaloriesChart({ bars, range, labelledBy }: { bars: TrendBar[]; range: TrendRange; labelledBy: string }) {
  // by date and not by position: at midnight the bars shift
  const [selected, setSelected] = useState<string>()
  const chosen = bars.find((bar) => bar.from === selected)
  const max = Math.max(...bars.flatMap((bar) => [bar.kcal ?? 0, bar.goal ?? 0]), 1)
  const x = (i: number) => `${(i / bars.length) * 100}%`

  return (
    <>
      {/* always there: a screen reader announces what appears inside. It keeps its line so that nothing shifts */}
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
                    // hollow: it was logged, but there is no total; the little dash is "not logged"
                    <span data-testid="point" className="mb-1 h-2.5 w-2.5 rounded-full border-2 border-accent" />
                  ) : bar.kcal === undefined ? (
                    <span className="h-[3px] w-[70%] max-w-[14px] bg-line2" />
                  ) : (
                    <span
                      data-testid="bar"
                      className={`w-[70%] max-w-[14px] rounded-t ${bar.isToday ? 'bg-accent/50' : 'bg-accent'}`}
                      // with a minimum: a very low day next to a very high one is still visible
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
