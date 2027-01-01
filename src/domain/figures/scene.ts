import { solve } from './kinematics'
import { cycleSeconds, frameAt, stillFrame, type Frame } from './timeline'
import type { BodyFigure, Figure, Gear, Pt, Shape, SketchFigure, Skeleton, Spot, Tone } from './types'

export type { Shape, Tone }

export const VIEWBOX = { width: 240, height: 200 }
export const FLOOR_Y = 180

/* Colors by role (`Tone`): person, far side, equipment, area to protect and floor. */
const line = (tone: Tone, width: number, ...points: Pt[]): Shape => ({ type: 'line', points, tone, width })
const circle = (tone: Tone, width: number, center: Pt, r: number, extra: { dash?: string; fill?: 'surface' | 'tone' } = {}): Shape =>
  ({ type: 'circle', center, r, tone, width, ...extra })
const rect = (tone: Tone, width: number, x: number, y: number, w: number, h: number): Shape =>
  line(tone, width, [x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y])
const move = (p: Pt, dx: number, dy: number): Pt => [p[0] + dx, p[1] + dy]
const lerp = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]

function spot(where: Spot, body: Skeleton): Pt {
  if (Array.isArray(where)) return where
  if (typeof where === 'string') return body[where]
  // with `toward`, an intermediate point of the limb (at fraction `along` of the way)
  const base = where.toward ? lerp(body[where.at], body[where.toward], where.along ?? 0.5) : body[where.at]
  return move(base, where.dx ?? 0, where.dy ?? 0)
}

/** The free pieces (`path` and `disc`), in front of or behind the person. */
function free(gear: Gear, body: Skeleton, front: boolean): Shape[] {
  if ((gear.kind !== 'path' && gear.kind !== 'disc') || Boolean(gear.front) !== front) return []
  const tone = gear.tone ?? 'gear'
  if (gear.kind === 'path') return [{ ...line(tone, gear.width ?? 3, ...gear.points.map((p) => spot(p, body))), dash: gear.dash }]
  return [circle(tone, gear.width ?? 3, spot(gear.at, body), gear.r, { dash: gear.dash, fill: gear.solid ? 'tone' : undefined })]
}

/** What goes behind the person: the surroundings. */
function scenery(gear: Gear, body: Skeleton): Shape[] {
  switch (gear.kind) {
    case 'path':
    case 'disc':
      return free(gear, body, false)
    case 'dipbars':
      return gear.xs.flatMap((x) => [
        line('gear', 4, [x, gear.y], [x, FLOOR_Y - 2]),
        line('gear', 3, [x - 9, FLOOR_Y - 2], [x + 9, FLOOR_Y - 2]),
      ])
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
      // tall post and band joining it to the back of the joint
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
      // two hands seen from above: index fingers and thumbs touch and leave a diamond in the middle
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

/** What the person holds: it is drawn on top. */
function held(gear: Gear, body: Skeleton, ball: Pt | undefined, scale: number): Shape[] {
  switch (gear.kind) {
    case 'path':
    case 'disc':
      return free(gear, body, true)
    case 'dipbars':
      return gear.xs.map((x) => circle('gear', 3, [x, gear.y], 5, { fill: 'tone' }))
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
      // the weight hangs in the direction of the forearm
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

/** The loose ball travels between its positions; in the hands it follows the hand. */
function ballPosition(figure: BodyFigure, frame: Frame): Pt | undefined {
  const gear = figure.gear.find((g) => g.kind === 'ball')
  if (gear?.kind !== 'ball') return undefined
  const at = (index: number): Pt => {
    const pose = figure.poses[index]
    return pose.ball ?? move(solve(figure, pose).nearHand, gear.radius - 4, 0)
  }
  if (!figure.poses[frame.from].ball && !figure.poses[frame.to].ball) return undefined
  return lerp(at(frame.from), at(frame.to), frame.t)
}

/** The close-up: each point travels from one pose to the other. */
function sketch(figure: SketchFigure, frame: Frame): Shape[] {
  return figure.poses[frame.from].map((a, i): Shape => {
    const b = figure.poses[frame.to][i]
    if (a.type === 'line' && b.type === 'line') return { ...a, points: a.points.map((p, j) => lerp(p, b.points[j], frame.t)) }
    if (a.type === 'circle' && b.type === 'circle') return { ...a, center: lerp(a.center, b.center, frame.t), r: a.r + (b.r - a.r) * frame.t }
    throw new Error('Las dos poses del primer plano no tienen las mismas piezas')
  })
}

/** Hip→shoulder, with the arch of the torso if there is one. */
function spine(body: Skeleton, curve: number): Pt[] {
  if (!curve) return [body.hip, body.shoulder]
  const dx = body.shoulder[0] - body.hip[0]
  const dy = body.shoulder[1] - body.hip[1]
  const d = Math.hypot(dx, dy) || 1
  return [0, 0.25, 0.5, 0.75, 1].map((u) => move(lerp(body.hip, body.shoulder, u), (-dy / d) * curve * 4 * u * (1 - u), (dx / d) * curve * 4 * u * (1 - u)))
}

/** Everything drawn in one frame, from back to front. */
export function scene(figure: Figure, frame: Frame): Shape[] {
  if (figure.view === 'sketch') return sketch(figure, frame)
  const pose = frame.pose!
  const body = solve(figure, pose)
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
    line('body', 5, ...spine(body, pose.curve ?? 0)),
    ...(front ? [line('body', 5, body.farHip, body.nearHip), line('body', 5, body.farShoulder, body.nearShoulder)] : []),
    circle('body', 4, body.head, 10 * scale, { fill: 'surface' }),
    leg('near', 'body'),
    arm('near', 'body'),
    ...figure.gear.flatMap((g) => held(g, body, ballPosition(figure, frame), scale)),
    circle('care', 2, zone, 13, { dash: '4 4' }),
  ]
}

export type Box = { x: number; y: number; width: number; height: number }
const MIN_BOX = { width: 130, height: 110 }

/** The framing of a figure: what it occupies over its whole movement, so it does not change while animating. */
export function frameBox(figure: Figure): Box {
  const total = cycleSeconds(figure)
  const frames = [
    ...figure.poses.map((_, i) => stillFrame(figure, i)),
    ...Array.from({ length: 48 }, (_, i) => frameAt(figure, (i / 48) * total)),
  ]
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const shape of frames.flatMap((f) => scene(figure, f))) {
    const margin = (shape.type === 'circle' ? shape.r : 0) + shape.width / 2
    for (const [x, y] of shape.type === 'line' ? shape.points : [shape.center]) {
      // the floor crosses the whole drawing: it counts for the height, not for the width
      if (shape.tone !== 'floor' || shape.type === 'circle') {
        left = Math.min(left, x - margin)
        right = Math.max(right, x + margin)
      }
      top = Math.min(top, y - margin)
      bottom = Math.max(bottom, y + margin)
    }
  }
  const pad = 5
  const width = Math.max(right - left + pad * 2, MIN_BOX.width)
  const height = Math.max(bottom - top + pad * 2, MIN_BOX.height)
  return { x: (left + right - width) / 2, y: bottom + pad - height, width, height }
}
