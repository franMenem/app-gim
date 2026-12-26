import { useMemo } from 'react'
import { frameBox, scene, type Shape, type Tone } from '../domain/figures/scene'
import type { Frame } from '../domain/figures/timeline'
import type { Figure } from '../domain/figures/types'

const STROKE: Record<Tone, string> = {
  body: 'stroke-fg',
  far: 'stroke-muted opacity-50',
  gear: 'stroke-accent',
  care: 'stroke-power',
  floor: 'stroke-line2',
}
const FILL: Record<Tone, string> = { body: 'fill-fg', far: 'fill-muted', gear: 'fill-accent', care: 'fill-power', floor: 'fill-line2' }

function draw(shape: Shape, key: number) {
  const common = { className: STROKE[shape.tone], strokeWidth: shape.width, strokeDasharray: shape.dash }
  if (shape.type === 'line') {
    return <polyline key={key} {...common} points={shape.points.map((p) => p.join(',')).join(' ')} fill="none" strokeLinecap="round" strokeLinejoin="round" />
  }
  const fill = shape.fill === 'surface' ? 'fill-surface' : shape.fill === 'tone' ? FILL[shape.tone] : ''
  return <circle key={key} {...common} className={`${STROKE[shape.tone]} ${fill}`} cx={shape.center[0]} cy={shape.center[1]} r={shape.r} fill={fill ? undefined : 'none'} />
}

export function FigureDrawing({ figure, frame }: { figure: Figure; frame: Frame }) {
  const box = useMemo(() => frameBox(figure), [figure])
  return (
    <svg
      role="img"
      aria-label={`Dibujo de ${figure.name}`}
      viewBox={`${box.x} ${box.y} ${box.width} ${box.height}`}
      className="h-[25dvh] w-full flex-none rounded-[14px] bg-surface"
    >
      {scene(figure, frame).map(draw)}
    </svg>
  )
}
