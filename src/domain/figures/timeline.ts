import type { Figure, Limb, Pose, Pt } from './types'

const mix = (a: number, b: number, t: number) => a + (b - a) * t
const mixPt = (a: Pt, b: Pt, t: number): Pt => [mix(a[0], b[0], t), mix(a[1], b[1], t)]

function mixLimb(a: Limb, b: Limb, t: number): Limb {
  if (Array.isArray(a) && Array.isArray(b)) return mixPt(a, b, t)
  if (!Array.isArray(a) && !Array.isArray(b)) {
    if ('to' in a && 'to' in b) return { to: mixPt(a.to, b.to, t), bend: a.bend }
    if ('rel' in a && 'rel' in b) return { rel: mixPt(a.rel, b.rel, t), bend: a.bend }
  }
  throw new Error('Las dos poses definen un miembro de formas distintas')
}

const FULL: [number, number] = [1, 1]

/** Interpola ángulos (no posiciones de las articulaciones): así los segmentos no cambian de largo. */
export function mixPose(a: Pose, b: Pose, t: number): Pose {
  return {
    anchor: mixPt(a.anchor, b.anchor, t),
    torso: mix(a.torso, b.torso, t),
    neck: mix(a.neck ?? a.torso, b.neck ?? b.torso, t),
    leg: mixLimb(a.leg, b.leg, t),
    farLeg: mixLimb(a.farLeg ?? a.leg, b.farLeg ?? b.leg, t),
    arm: mixLimb(a.arm, b.arm, t),
    farArm: mixLimb(a.farArm ?? a.arm, b.farArm ?? b.arm, t),
    foot: mix(a.foot ?? 90, b.foot ?? 90, t),
    farFoot: mix(a.farFoot ?? a.foot ?? 90, b.farFoot ?? b.foot ?? 90, t),
    legShort: mixPt(a.legShort ?? FULL, b.legShort ?? FULL, t),
    farLegShort: mixPt(a.farLegShort ?? a.legShort ?? FULL, b.farLegShort ?? b.legShort ?? FULL, t),
    armShort: mixPt(a.armShort ?? FULL, b.armShort ?? FULL, t),
    farArmShort: mixPt(a.farArmShort ?? a.armShort ?? FULL, b.farArmShort ?? b.armShort ?? FULL, t),
    curve: mix(a.curve ?? 0, b.curve ?? 0, t),
  }
}

export type Frame = {
  /** Solo en las figuras de cuerpo entero. */
  pose?: Pose
  text: string
  /** Avance del balón entre sus dos posiciones, para dibujarlo suelto. */
  from: number
  to: number
  t: number
}

export function cycleSeconds(figure: Figure): number {
  return figure.phases.reduce((sum, p) => sum + p.seconds, 0)
}

const ease = (u: number) => (1 - Math.cos(Math.PI * u)) / 2

/** El cuadro a los `seconds` de empezado el bucle. */
export function frameAt(figure: Figure, seconds: number): Frame {
  const total = cycleSeconds(figure)
  let left = total > 0 ? ((seconds % total) + total) % total : 0
  let from = 0
  for (const phase of figure.phases) {
    if (left < phase.seconds) {
      const t = phase.linear ? left / phase.seconds : ease(left / phase.seconds)
      if (figure.view === 'sketch') return { text: phase.text, from, to: phase.to, t }
      const pose = mixPose(figure.poses[from], figure.poses[phase.to], t)
      if (phase.lift) pose.anchor = [pose.anchor[0], pose.anchor[1] - phase.lift * Math.sin(Math.PI * t)]
      return { pose, text: phase.text, from, to: phase.to, t }
    }
    left -= phase.seconds
    from = phase.to
  }
  return stillFrame(figure, 0, figure.phases[0].text)
}

/** Una pose quieta, por índice. */
export function stillFrame(figure: Figure, index: number, text?: string): Frame {
  const phase = figure.phases.find((p) => p.to === index && p.seconds > 0) ?? figure.phases[0]
  return { pose: figure.view === 'sketch' ? undefined : figure.poses[index], text: text ?? phase.text, from: index, to: index, t: 0 }
}
