import { useEffect, useRef, useState, type ReactNode } from 'react'
import { axisTicks, type HistorySummary } from '../domain/history'
import { formatWeight } from '../domain/text'
import { formatClock, formatDayMonth, formatDayMonthNumeric, formatShortDate } from '../lib/format'

type Point = HistorySummary['points'][number]

const HEIGHT = 176
// leaves room for the last point's label when it is the highest
const TOP = 26
const BOTTOM = 150
const PAD_X = 28
/** Minimum width of each point: it is also the touch area. */
const TOUCH = 44
const MIN_WIDTH = 290
const AXIS_WIDTH = 32

const captions = { kg: 'Peso de trabajo por sesión', reps: 'Repeticiones por sesión', s: 'Duración por sesión', pace: 'Ritmo por salida' } as const

export function formatValue(value: number, unit: Point['unit']): string {
  if (unit === 'kg') return `${formatWeight(value)} kg`
  // seconds per kilometer: "5:50"
  if (unit === 'pace') return formatClock(value)
  return unit === 'reps' ? `${value} reps` : `${value} s`
}

type Props = {
  points: Point[]
  title?: string
  /** Dotted line to compare against, with its label. */
  reference?: { value: number; label: string }
  /** Goes above the title, inside the card. */
  header?: ReactNode
  /** Goes below the chart. */
  children?: ReactNode
}

/**
 * Single-series line chart: one value per session, with 4 ticks on the Y axis, the last point labeled and the rest on
 * tapping them. With many sessions it scrolls sideways so that each point keeps its 44 px touch area.
 */
export function HistoryChart({ points, title, reference, header, children }: Props) {
  // the selected point holds only for the series in which it was tapped: on changing chart it is forgotten
  const [selection, setSelection] = useState<{ title?: string; index: number } | null>(null)
  const selected = selection && selection.title === title && selection.index < points.length ? selection.index : null
  const scroller = useRef<HTMLDivElement>(null)
  useEffect(() => {
    // starts by showing the most recent
    if (scroller.current) scroller.current.scrollLeft = scroller.current.scrollWidth
  }, [points.length, title])

  const unit = points[0].unit
  const ticks = axisTicks([...points.map((p) => p.value), ...(reference ? [reference.value] : [])])
  const low = ticks[0]
  const high = ticks[3]
  const yOf = (value: number) => BOTTOM - ((value - low) / (high - low)) * (BOTTOM - TOP)

  const width = Math.max(MIN_WIDTH, points.length * TOUCH + 2 * PAD_X - TOUCH)
  const usable = width - 2 * PAD_X
  const xOf = (i: number) => (points.length === 1 ? width / 2 : PAD_X + (i * usable) / (points.length - 1))
  const lastIndex = points.length - 1

  const caption = title ?? captions[unit]
  const series = `${caption}: ${points.map((p) => `${formatDayMonth(p.date)} ${formatValue(p.value, unit)}`).join(', ')}`
  const label = reference ? `${series}. Tu RM: ${formatValue(reference.value, unit)}` : series

  const lastY = yOf(points[lastIndex].value)
  const referenceY = reference ? yOf(reference.value) : 0
  // the label goes above the line, unless there it would overlap the last point's one or leave the chart
  const referenceBelow = Math.abs(referenceY - lastY) < 20 || referenceY < 18

  const tooltip = selected === null ? null : (() => {
    const p = points[selected]
    const lines = [formatShortDate(p.date), formatValue(p.value, unit)]
    const boxWidth = Math.max(...lines.map((l) => l.length)) * 7.5 + 20
    const px = xOf(selected)
    const py = yOf(p.value)
    const above = py - 58 >= 0
    const x = Math.min(Math.max(px - boxWidth / 2, 2), width - boxWidth - 2)
    return { lines, boxWidth, x, y: above ? py - 58 : py + 14, px }
  })()

  return (
    <figure className="m-0 flex flex-col gap-2 rounded-2xl border border-line bg-surface px-3.5 pb-2.5 pt-3.5">
      <figcaption className="flex flex-col gap-2.5 text-[15px] font-semibold">
        {header}
        {caption}
      </figcaption>
      <div className="flex">
        <svg width={AXIS_WIDTH} height={HEIGHT} viewBox={`0 0 ${AXIS_WIDTH} ${HEIGHT}`} aria-hidden="true" className="flex-none">
          <g fontFamily="Barlow, sans-serif" fontSize="12" className="fill-muted">
            {ticks.map((t) => (
              <text key={t} data-testid="y-tick" x="0" y={yOf(t) + 4}>{unit === 'pace' ? formatClock(Math.round(t)) : formatWeight(t)}</text>
            ))}
          </g>
        </svg>
        <div className="relative min-w-0 flex-1">
          {reference && (
            // apart from the scrolling chart, so that the label is always seen
            <svg width="100%" height={HEIGHT} aria-hidden="true" className="pointer-events-none absolute left-0 top-0">
              <text x="4" y={referenceBelow ? referenceY + 15 : referenceY - 6} fontFamily="Barlow, sans-serif" fontSize="12" fontWeight="700" className="fill-muted">
                {reference.label}
              </text>
            </svg>
          )}
          <div ref={scroller} className="overflow-x-auto overscroll-x-contain">
            <svg width={width} height={HEIGHT} viewBox={`0 0 ${width} ${HEIGHT}`} role="img" aria-label={label} className="block">
              <rect data-testid="chart-background" x="0" y="0" width={width} height={HEIGHT} fill="transparent" onClick={() => setSelection(null)} />
              <g stroke="#243140" strokeWidth="1">
                {ticks.map((t) => <line key={t} x1="0" y1={yOf(t)} x2={width} y2={yOf(t)} />)}
              </g>
              {reference && (
                <line data-testid="reference-line" x1="0" y1={referenceY} x2={width} y2={referenceY} strokeWidth="2" strokeDasharray="6 5" className="stroke-muted" />
              )}
              {points.length > 1 && (
                <polyline
                  points={points.map((p, i) => `${xOf(i)},${yOf(p.value)}`).join(' ')}
                  fill="none" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" className="stroke-accent"
                />
              )}
              <g strokeWidth="2" className="fill-accent stroke-surface">
                {points.map((p, i) => (
                  <circle key={`${p.date}#${i}`} cx={xOf(i)} cy={yOf(p.value)} r={i === selected ? 7 : i === lastIndex ? 6 : 5} />
                ))}
              </g>
              {selected !== lastIndex && (
                <text
                  className="last-value-label fill-fg" x={Math.min(xOf(lastIndex), width - 24)} y={lastY - 14}
                  textAnchor="middle" fontFamily="Barlow, sans-serif" fontSize="13" fontWeight="700"
                >
                  {formatValue(points[lastIndex].value, unit)}
                </text>
              )}
              <g fontFamily="Barlow, sans-serif" fontSize="12" textAnchor="middle" className="fill-muted">
                {points.map((p, i) => <text key={`${p.date}#${i}`} x={xOf(i)} y={HEIGHT - 6}>{formatDayMonthNumeric(p.date)}</text>)}
              </g>
              {points.map((p, i) => (
                <rect
                  key={`${p.date}#${i}`}
                  data-testid="touch-point"
                  x={xOf(i) - TOUCH / 2}
                  y="0"
                  width={TOUCH}
                  height={HEIGHT}
                  fill="transparent"
                  className="cursor-pointer"
                  onClick={() => setSelection(selected === i ? null : { title, index: i })}
                />
              ))}
              {tooltip && (
                <g role="tooltip" pointerEvents="none">
                  <rect x={tooltip.x} y={tooltip.y} width={tooltip.boxWidth} height="44" rx="8" strokeWidth="1" className="fill-surface2 stroke-line2" />
                  <text x={tooltip.x + tooltip.boxWidth / 2} y={tooltip.y + 17} textAnchor="middle" fontFamily="Barlow, sans-serif" fontSize="12" className="fill-muted">{tooltip.lines[0]}</text>
                  <text x={tooltip.x + tooltip.boxWidth / 2} y={tooltip.y + 36} textAnchor="middle" fontFamily="Barlow, sans-serif" fontSize="14" fontWeight="700" className="fill-fg">{tooltip.lines[1]}</text>
                </g>
              )}
            </svg>
          </div>
        </div>
      </div>
      {children}
    </figure>
  )
}
