/**
 * The measurements of a result over time. `HistoryChart`, which joins all the points, is not forced to fit: here only
 * two consecutive ones from the same lab are joined, each lab has its own shape and no range is drawn.
 */
import { axisTicks } from '../../domain/history'
import { formatDay, formatNumber } from '../../domain/labs/format'
import type { Measurement } from '../../domain/labs/history'
import { textKey } from '../../domain/labs/keys'
import { groupOf, STATUS_LABEL } from '../../domain/labs/status'

export const NO_LAB = 'Sin laboratorio'
const SHAPES = ['circle', 'diamond', 'square', 'triangle', 'ring', 'cross'] as const
type ShapeKind = (typeof SHAPES)[number]

export const labKey = ({ report }: Measurement) => textKey(report.lab)

export type LabShape = { name: string; shape: ShapeKind }

/** Each lab with its shape, in order of appearance. */
export function labShapes(list: Measurement[]): Map<string, LabShape> {
  const labs = new Map<string, LabShape>()
  for (const m of list) {
    const key = labKey(m)
    if (!labs.has(key)) labs.set(key, { name: m.report.lab || NO_LAB, shape: SHAPES[labs.size % SHAPES.length] })
  }
  return labs
}

function Shape({ kind, x, y }: { kind: ShapeKind; x: number; y: number }) {
  if (kind === 'circle') return <circle cx={x} cy={y} r="6.5" fill="currentColor" />
  if (kind === 'ring') return <circle cx={x} cy={y} r="5.5" fill="none" stroke="currentColor" strokeWidth="2.5" />
  if (kind === 'square') return <rect x={x - 6} y={y - 6} width="12" height="12" fill="currentColor" />
  const d = {
    diamond: `M${x} ${y - 8}l8 8-8 8-8-8z`,
    triangle: `M${x} ${y - 7.5}l7.5 13.5h-15z`,
    cross: `M${x - 2} ${y - 7}h4v5h5v4h-5v5h-4v-5h-5v-4h5z`,
  }[kind]
  return <path d={d} fill="currentColor" />
}

export function ShapeMark({ kind }: { kind: ShapeKind }) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" className="flex-none text-soft">
      <Shape kind={kind} x={8} y={8} />
    </svg>
  )
}

const WIDTH = 320
const [RIGHT, TOP, BOTTOM] = [WIDTH - 36, 30, 160]
/** Approximate width of a character: of an axis tick (12 px) and of a value (13 px bold). */
const [TICK_CHAR, VALUE_CHAR] = [7, 8]
const shortDay = (day: string) => `${formatDay(day).slice(0, 6)}${day.slice(2, 4)}`

/** Of the labels that overlap, the one earlier in the list stays. */
function fitting<T>(items: T[], overlaps: (a: T, b: T) => boolean): Set<T> {
  const kept: T[] = []
  for (const item of items) if (!kept.some((other) => overlaps(item, other))) kept.push(item)
  return new Set(kept)
}

/**
 * Where each value is written: above the point and, if there it overlaps another point or value, below, without getting
 * into the axis or out of the chart. They are placed in list order; one that does not fit is not written (it is in the
 * measurements).
 */
function placeValues<T extends { x: number; y: number; label: string }>(points: T[], left: number): Map<T, { x: number; y: number }> {
  const placed = new Map<T, { x: number; y: number }>()
  const taken: Array<{ x: number; y: number; w: number; h: number; of: T }> =
    points.map((of) => ({ x: of.x, y: of.y, w: 13, h: 13, of }))
  for (const of of points) {
    const w = of.label.length * VALUE_CHAR
    const x = Math.min(Math.max(of.x, left + w / 2), WIDTH - w / 2)
    // the dates are at the very bottom
    const y = [of.y - 18, of.y + 18].find((at) => at <= BOTTOM + 8 && taken.every((box) =>
      box.of === of || Math.abs(box.x - x) >= (box.w + w) / 2 || Math.abs(box.y - at) >= (box.h + 14) / 2))
    if (y === undefined) continue
    taken.push({ x, y, w, h: 14, of })
    // from the center to the text baseline
    placed.set(of, { x, y: y + 5 })
  }
  return placed
}

export function LabChart({ list, name, unit }: { list: Measurement[]; name: string; unit?: string }) {
  const labs = labShapes(list)
  const plotted = list.filter((m) => m.point)
  const ticks = axisTicks(plotted.map((m) => m.point!.value), -6)
  // the axis takes what its longest tick asks for
  const tickEnd = 4 + Math.max(...ticks.map((tick) => formatNumber(tick).length)) * TICK_CHAR
  const grid = tickEnd + 6
  const left = grid + 28
  const [low, high] = [ticks[0], ticks[3]]
  const times = plotted.map((m) => Date.parse(m.report.day))
  const [first, last] = [Math.min(...times), Math.max(...times)]
  const points = plotted.map((m, i) => {
    const { value, decimals } = m.point!
    const outside = groupOf(m.status) === 'outside'
    const arrow = m.status === 'above' ? '↑ ' : m.status === 'below' ? '↓ ' : ''
    return {
      m,
      // the axis goes by the dates: two reports close together stay close together
      x: last === first ? (left + RIGHT) / 2 : left + ((times[i] - first) / (last - first)) * (RIGHT - left),
      y: BOTTOM - ((value - low) / (high - low)) * (BOTTOM - TOP),
      outside,
      label: arrow + formatNumber(value, decimals),
    }
  })
  const newest = [...points].reverse()
  const values = placeValues(newest, grid)
  const dates = fitting([newest[0], points[0], ...newest.slice(1)], (a, b) => Math.abs(a.x - b.x) < 60)
  // the whole lab, also what was left without a point: if there was another in between, they are not joined
  const joined = (a: Measurement, b: Measurement) =>
    labKey(a) !== '' && labKey(a) === labKey(b) &&
    list.slice(list.indexOf(a) + 1, list.indexOf(b)).every((between) => labKey(between) === labKey(a))

  const description = points
    .map(({ m }) => {
      const status = groupOf(m.status) === 'outside' ? `, ${STATUS_LABEL[m.status].slice(2).toLowerCase()} del rango` : ''
      return `${formatDay(m.report.day)}: ${formatNumber(m.point!.value, m.point!.decimals)}, ${labs.get(labKey(m))!.name}${status}`
    })
    .join('. ')

  const above = points.some((p) => p.m.status === 'above')
  const below = points.some((p) => p.m.status === 'below')

  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-surface p-4">
      {unit && <p className="m-0 text-sm text-muted [overflow-wrap:anywhere]">{unit}</p>}
      <svg
        viewBox={`0 0 ${WIDTH} 196`}
        role="img"
        aria-label={`Gráfico de ${name}${unit ? ` en ${unit}` : ''}. ${description}.`}
        className="block w-full tabular-nums"
      >
        {ticks.map((tick) => {
          const y = BOTTOM - ((tick - low) / (high - low)) * (BOTTOM - TOP)
          return (
            <g key={tick}>
              <line x1={grid} x2={WIDTH} y1={y} y2={y} className="stroke-line" />
              <text x={tickEnd} y={y + 4} textAnchor="end" fontSize="12" className="fill-muted">{formatNumber(tick)}</text>
            </g>
          )
        })}
        {points.slice(1).map((p, i) => joined(points[i].m, p.m) && (
          <line key={i} data-testid="link" x1={points[i].x} y1={points[i].y} x2={p.x} y2={p.y} strokeWidth="2" className="stroke-muted" />
        ))}
        {points.map((p, i) => (
          <g key={i} data-testid="point" className={p.outside ? 'text-power' : 'text-fg'}>
            <Shape kind={labs.get(labKey(p.m))!.shape} x={p.x} y={p.y} />
            {values.has(p) && <text {...values.get(p)} textAnchor="middle" fontSize="13" fontWeight="700" fill="currentColor">{p.label}</text>}
            {dates.has(p) && <text x={p.x} y="190" textAnchor="middle" fontSize="12" className="fill-muted">{shortDay(p.m.report.day)}</text>}
          </g>
        ))}
      </svg>
      <ul className="m-0 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 text-sm text-soft">
        {[...labs].map(([key, { name: lab, shape }]) => (
          <li key={key} className="flex min-w-0 items-center gap-2 [overflow-wrap:anywhere]"><ShapeMark kind={shape} />{lab}</li>
        ))}
      </ul>
      {(above || below) && (
        <p className="m-0 text-sm text-muted">
          {above && below ? 'Ámbar, ↑ y ↓: fuera del rango de su laboratorio.' : `Ámbar y ${above ? '↑: por encima' : '↓: por debajo'} del rango de su laboratorio.`}
        </p>
      )}
    </div>
  )
}
