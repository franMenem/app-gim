import { solve } from './kinematics'
import type { Frame } from './timeline'
import type { Figure, Gear, Pt, Skeleton } from './types'

export const VIEWBOX = { width: 240, height: 200 }
export const FLOOR_Y = 180

/** Colores por función: persona, lado lejano, implemento, zona a cuidar y piso. */
export type Tone = 'body' | 'far' | 'gear' | 'care' | 'floor'
export type Shape =
  | { type: 'line'; points: Pt[]; tone: Tone; width: number; dash?: string }
  | { type: 'circle'; center: Pt; r: number; tone: Tone; width: number; dash?: string; fill?: 'surface' | 'tone' }

const line = (tone: Tone, width: number, ...points: Pt[]): Shape => ({ type: 'line', points, tone, width })
const circle = (tone: Tone, width: number, center: Pt, r: number, extra: { dash?: string; fill?: 'surface' | 'tone' } = {}): Shape =>
  ({ type: 'circle', center, r, tone, width, ...extra })
const rect = (tone: Tone, width: number, x: number, y: number, w: number, h: number): Shape =>
  line(tone, width, [x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y])
const move = (p: Pt, dx: number, dy: number): Pt => [p[0] + dx, p[1] + dy]
const lerp = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]

/** Lo que va detrás de la persona: el entorno. */
function scenery(gear: Gear, body: Skeleton): Shape[] {
  switch (gear.kind) {
    case 'bench': {
      const posts = [lerp(gear.from, gear.to, 0.15), lerp(gear.from, gear.to, 0.85)]
      if (gear.bare) return [line('gear', 7, gear.from, gear.to)]
      return [line('gear', 7, gear.from, gear.to), ...posts.map((p) => line('gear', 3, p, [p[0], FLOOR_Y - 2]))]
    }
    case 'box':
      return [rect('gear', 3, gear.x, gear.y, gear.width, FLOOR_Y - 2 - gear.y)]
    case 'wall':
      return [line('gear', 5, [gear.x, 12], [gear.x, FLOOR_Y - 3])]
    case 'pullbar':
      return gear.width === undefined
        ? [line('gear', 3, [gear.at[0] - 56, FLOOR_Y - 2], [gear.at[0] - 56, gear.at[1]], gear.at), circle('gear', 3, gear.at, 4, { fill: 'tone' })]
        : [
            line('gear', 5, move(gear.at, -gear.width / 2, 0), move(gear.at, gear.width / 2, 0)),
            ...[-1, 1].map((s) => line('gear', 3, move(gear.at, (s * gear.width!) / 2, 0), [gear.at[0] + (s * gear.width!) / 2, FLOOR_Y - 2])),
          ]
    case 'rail':
      return [line('gear', 5, gear.from, gear.to), line('gear', 3, gear.to, [gear.to[0], FLOOR_Y - 2])]
    case 'band': {
      // poste alto y banda que lo une con la parte de atrás de la articulación
      const back = move(body[gear.to], -5, 0)
      return [
        line('gear', 6, [gear.from[0], gear.from[1] - 50], [gear.from[0], FLOOR_Y - 2]),
        line('gear', 3, gear.from, back),
        line('gear', 3, move(back, 0, -9), move(back, 0, 9)),
      ]
    }
    case 'towel':
      return [circle('gear', 3, gear.at, 4)]
    case 'arrow': {
      const angle = Math.atan2(gear.to[1] - gear.from[1], gear.to[0] - gear.from[0])
      const wing = (side: number): Pt => move(gear.to, -7 * Math.cos(angle + side), -7 * Math.sin(angle + side))
      return [line('gear', 3, gear.from, gear.to), line('gear', 3, wing(0.6), gear.to, wing(-0.6))]
    }
    case 'diamond': {
      const [x, y] = gear.at
      // dos manos vistas desde arriba: índices y pulgares se tocan y dejan un rombo en el medio
      const hand = (side: 1 | -1): Shape => {
        const p = (dx: number, dy: number): Pt => [x + side * dx, y + dy]
        return line('body', 2.5, p(5, 24), p(8, 15), p(1, 10), p(10, -1), p(1, -13), p(5, -19), p(13, -15), p(19, -5), p(20, 8), p(15, 16), p(15, 24))
      }
      return [circle('floor', 2, gear.at, 32), hand(1), hand(-1)]
    }
    default:
      return []
  }
}

/** Lo que la persona carga: se dibuja encima. */
function held(gear: Gear, body: Skeleton, ball: Pt | undefined, scale: number): Shape[] {
  switch (gear.kind) {
    case 'bar': {
      const base = gear.at === 'hands' ? body.nearHand : gear.at === 'shoulders' ? body.shoulder : body.hip
      const center = move(base, gear.offset?.[0] ?? 0, gear.offset?.[1] ?? 0)
      return [circle('gear', 4, center, gear.radius), circle('gear', 2, center, 3, { fill: 'tone' })]
    }
    case 'dumbbells': {
      const hands = gear.only ? [body[`${gear.only}Hand`]] : [body.farHand, body.nearHand]
      return hands.flatMap((h) => [
        line('gear', 3, move(h, -7, 0), move(h, 7, 0)),
        line('gear', 5, move(h, -8, -5), move(h, -8, 5)),
        line('gear', 5, move(h, 8, -5), move(h, 8, 5)),
      ])
    }
    case 'kettlebell': {
      // la pesa cuelga en la dirección del antebrazo
      const dx = body.nearHand[0] - body.nearElbow[0]
      const dy = body.nearHand[1] - body.nearElbow[1]
      const d = Math.hypot(dx, dy) || 1
      const center = move(body.nearHand, (dx / d) * 11, (dy / d) * 11)
      return [line('gear', 3, body.nearHand, center), circle('gear', 3, center, 9, { fill: 'tone' })]
    }
    case 'ball':
      return [circle('gear', 4, ball ?? move(body.nearHand, gear.radius - 4, 0), gear.radius)]
    case 'load': {
      const dx = body.shoulder[0] - body.hip[0]
      const dy = body.shoulder[1] - body.hip[1]
      const d = Math.hypot(dx, dy) || 1
      const [nx, ny] = [(dy / d) * 7 * scale, (-dx / d) * 7 * scale]
      return [line('gear', 7, move(lerp(body.hip, body.shoulder, 0.55), nx, ny), move(lerp(body.hip, body.shoulder, 0.9), nx, ny))]
    }
    default:
      return []
  }
}

/** El balón suelto viaja entre sus posiciones; en las manos sigue a la mano. */
function ballPosition(figure: Figure, frame: Frame): Pt | undefined {
  const gear = figure.gear.find((g) => g.kind === 'ball')
  if (gear?.kind !== 'ball') return undefined
  const at = (index: number): Pt => {
    const pose = figure.poses[index]
    return pose.ball ?? move(solve(figure, pose).nearHand, gear.radius - 4, 0)
  }
  if (!figure.poses[frame.from].ball && !figure.poses[frame.to].ball) return undefined
  return lerp(at(frame.from), at(frame.to), frame.t)
}

/** Todo lo que se dibuja en un cuadro, de atrás hacia adelante. */
export function scene(figure: Figure, frame: Frame): Shape[] {
  const body = solve(figure, frame.pose)
  const scale = figure.scale ?? 1
  const front = figure.view === 'front'
  const farTone: Tone = front ? 'body' : 'far'
  const leg = (s: 'near' | 'far', tone: Tone) => line(tone, 5, body[`${s}Hip`], body[`${s}Knee`], body[`${s}Ankle`], body[`${s}Toe`])
  const arm = (s: 'near' | 'far', tone: Tone) => line(tone, 4, body[`${s}Shoulder`], body[`${s}Elbow`], body[`${s}Hand`])
  const zone = figure.zone.toward
    ? lerp(body[figure.zone.joint], body[figure.zone.toward], figure.zone.at ?? 0.5)
    : body[figure.zone.joint]

  return [
    line('floor', 2, [8, FLOOR_Y], [VIEWBOX.width - 8, FLOOR_Y]),
    ...figure.gear.flatMap((g) => scenery(g, body)),
    leg('far', farTone),
    arm('far', farTone),
    line('body', 5, body.hip, body.shoulder),
    ...(front ? [line('body', 5, body.farHip, body.nearHip), line('body', 5, body.farShoulder, body.nearShoulder)] : []),
    circle('body', 4, body.head, 10 * scale, { fill: 'surface' }),
    leg('near', 'body'),
    arm('near', 'body'),
    ...figure.gear.flatMap((g) => held(g, body, ballPosition(figure, frame), scale)),
    circle('care', 2, zone, 13, { dash: '4 4' }),
  ]
}
