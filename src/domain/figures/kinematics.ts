import type { BodyFigure, Limb, Pose, Pt, Skeleton } from './types'

export const LENGTHS = { shin: 42, thigh: 42, torso: 46, neck: 19, upperArm: 27, forearm: 27, foot: 14 }
/** Shoulder and hip width in the front view. */
const WIDTHS = { shoulder: 24, hip: 14 }

/** Vector of length `length` at `angle` degrees from the upward vertical, positive to the right. */
function polar(angle: number, length: number): Pt {
  const r = (angle * Math.PI) / 180
  return [Math.sin(r) * length, -Math.cos(r) * length]
}
const add = (a: Pt, b: Pt): Pt => [a[0] + b[0], a[1] + b[1]]
const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]]

/** Two fixed-length segments from `root` to `target`: returns the middle joint and the tip. */
function reach(root: Pt, target: Pt, first: number, second: number, bend: 1 | -1): [Pt, Pt] {
  const [dx, dy] = sub(target, root)
  const raw = Math.hypot(dx, dy)
  const d = Math.min(Math.max(raw, Math.abs(first - second) + 1e-6), first + second)
  const ux = raw === 0 ? 0 : dx / raw
  const uy = raw === 0 ? 1 : dy / raw
  const along = (first * first - second * second + d * d) / (2 * d)
  const height = Math.sqrt(Math.max(0, first * first - along * along)) * bend
  const mid: Pt = [root[0] + ux * along - uy * height, root[1] + uy * along + ux * height]
  return [mid, [root[0] + ux * d, root[1] + uy * d]]
}

/** [middle joint, tip] of a leg (from the hip) or an arm (from the shoulder). */
function limb(kind: 'leg' | 'arm', root: Pt, spec: Limb, scale: number, short: [number, number] = [1, 1]): [Pt, Pt] {
  const [first, second] = kind === 'leg'
    ? [LENGTHS.thigh * scale * short[1], LENGTHS.shin * scale * short[0]]
    : [LENGTHS.upperArm * scale * short[0], LENGTHS.forearm * scale * short[1]]
  if (Array.isArray(spec)) {
    if (kind === 'leg') {
      // the leg is defined from the bottom up: it is traversed backward from the hip
      const knee = sub(root, polar(spec[1], first))
      return [knee, sub(knee, polar(spec[0], second))]
    }
    const elbow = add(root, polar(spec[0], first))
    return [elbow, add(elbow, polar(spec[1], second))]
  }
  const target: Pt = 'to' in spec ? spec.to : add(root, [spec.rel[0] * scale, spec.rel[1] * scale])
  return reach(root, target, first, second, spec.bend)
}

export function solve(figure: BodyFigure, pose: Pose): Skeleton {
  const scale = figure.scale ?? 1
  const front = figure.view === 'front'
  const hipHalf = front ? (WIDTHS.hip * scale) / 2 : 0
  const shoulderHalf = front ? (WIDTHS.shoulder * scale) / 2 : 0

  /** The whole body with the hips at `hip`. */
  const build = (hip: Pt): Skeleton => {
    const shoulder = add(hip, polar(pose.torso, LENGTHS.torso * scale))
    const head = add(shoulder, polar(pose.neck ?? pose.torso, LENGTHS.neck * scale))
    const side = (which: 'near' | 'far') => {
      const sign = which === 'near' ? 1 : -1
      const hipSide: Pt = [hip[0] + sign * hipHalf, hip[1]]
      const shoulderSide: Pt = [shoulder[0] + sign * shoulderHalf, shoulder[1]]
      const near = which === 'near'
      const [knee, ankle] = limb('leg', hipSide, near ? pose.leg : pose.farLeg ?? pose.leg, scale, near ? pose.legShort : pose.farLegShort ?? pose.legShort)
      const [elbow, hand] = limb('arm', shoulderSide, near ? pose.arm : pose.farArm ?? pose.arm, scale, near ? pose.armShort : pose.farArmShort ?? pose.armShort)
      const footAngle = (which === 'near' ? pose.foot : pose.farFoot ?? pose.foot) ?? 90
      return { hip: hipSide, shoulder: shoulderSide, knee, ankle, elbow, hand, toe: add(ankle, polar(footAngle, LENGTHS.foot * scale)) }
    }
    const near = side('near')
    const far = side('far')
    return {
      hip, shoulder, head,
      nearHip: near.hip, nearShoulder: near.shoulder, nearKnee: near.knee, nearAnkle: near.ankle, nearToe: near.toe, nearElbow: near.elbow, nearHand: near.hand,
      farHip: far.hip, farShoulder: far.shoulder, farKnee: far.knee, farAnkle: far.ankle, farToe: far.toe, farElbow: far.elbow, farHand: far.hand,
    }
  }

  // The anchor comes from angles (or is the torso), so it is placed with a first pass and then translated.
  const probe = build([0, 0])
  return build(sub(pose.anchor, probe[figure.anchor]))
}
