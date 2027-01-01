export type Pt = [number, number]

/**
 * A two-segment limb. With angles: in the leg [shin (ankle→knee), thigh (knee→hip)];
 * in the arm [upper arm (shoulder→elbow), forearm (elbow→hand)]. They are measured from the upward vertical,
 * positive to the right. With contact: the foot or the hand go to `to` (a point of the drawing) or to `rel`
 * (offset from the hip or the shoulder) and `bend` picks which side the joint bends toward.
 */
export type Limb = [number, number] | { to: Pt; bend: 1 | -1 } | { rel: Pt; bend: 1 | -1 }

export type Pose = {
  /** Where the anchor joint ends up. */
  anchor: Pt
  /** Hip→shoulder. */
  torso: number
  /** Shoulder→head; if missing, it follows the torso. */
  neck?: number
  leg: Limb
  farLeg?: Limb
  arm: Limb
  farArm?: Limb
  /** Ankle→toe (90 = planted facing right). */
  foot?: number
  farFoot?: number
  /** Loose ball; if missing, it is in the hands. */
  ball?: Pt
  /**
   * Foreshortening: how much of each segment is seen when it points toward the viewer (1 = whole, in the plane).
   * In the leg [shin, thigh] and in the arm [upper arm, forearm], like the angles.
   */
  legShort?: [number, number]
  farLegShort?: [number, number]
  armShort?: [number, number]
  farArmShort?: [number, number]
  /** How much the torso arches, perpendicular to the hip→shoulder line (positive: to the right if standing). */
  curve?: number
}

export type Side = 'near' | 'far'
export type JointName = 'hip' | 'shoulder' | 'head' | `${Side}${'Knee' | 'Ankle' | 'Toe' | 'Elbow' | 'Hand' | 'Hip' | 'Shoulder'}`
export type Skeleton = Record<JointName, Pt>

/** A point of the drawing, a joint, or an offset joint. */
export type Spot = Pt | JointName | { at: JointName; toward?: JointName; along?: number; dx?: number; dy?: number }

export type Tone = 'body' | 'far' | 'gear' | 'care' | 'floor'

export type Gear =
  | { kind: 'bar'; at: 'hands' | 'shoulders' | 'hips'; radius: number; offset?: Pt }
  | { kind: 'dumbbells'; only?: Side }
  /** Free line: cable, band, strap, machine or pad. `front` = in front of the person. */
  | { kind: 'path'; points: Spot[]; width?: number; tone?: Tone; dash?: string; front?: boolean }
  /** Free circle: ball, foam roller, wheel, support or path. */
  | { kind: 'disc'; at: Spot; r: number; width?: number; tone?: Tone; dash?: string; solid?: boolean; front?: boolean }
  /** Parallel bars seen from the front: a tube with its post under each hand. */
  | { kind: 'dipbars'; y: number; xs: [number, number] }
  | { kind: 'kettlebell' }
  | { kind: 'ball'; radius: number }
  /** Plate or weight vest on the back. */
  | { kind: 'load' }
  /** Bench: board from `from` to `to` with legs down to the floor (`bare` = no legs). */
  | { kind: 'bench'; from: Pt; to: Pt; bare?: boolean }
  | { kind: 'box'; x: number; y: number; width: number }
  | { kind: 'wall'; x: number }
  /** Fixed bar seen from the side (point) or from the front (`width`). */
  | { kind: 'pullbar'; at: Pt; width?: number }
  | { kind: 'rail'; from: Pt; to: Pt }
  | { kind: 'band'; from: Pt; to: JointName }
  | { kind: 'towel'; at: Pt }
  | { kind: 'arrow'; from: Pt; to: Pt }
  /** Box showing the hands in a diamond. */
  | { kind: 'diamond'; at: Pt }

export type Phase = {
  /** Pose arrived at (index in `poses`). Each phase starts where the previous one ended. */
  to: number
  /** 0 = direct jump, not animated. */
  seconds: number
  text: string
  /** Extra height of the anchor halfway through the movement (jumps). */
  lift?: number
  /** No braking at the ends: for movements with several segments (pedaling, circles). */
  linear?: boolean
}

type Info = {
  name: string
  /** Other names it appears under in the routines. */
  aliases: string[]
  /** The loop's rhythm; the first starts at `poses[0]` and the last one has to return there. */
  phases: Phase[]
  /** Pose shown still (reduced motion). */
  still: number
  /** 2 or 3 short cautions. */
  cues: string[]
}

/** The whole person, from the side or from the front. */
export type BodyFigure = Info & {
  view: 'side' | 'front'
  /** Shrinks the person when the movement does not fit (arms up, box). */
  scale?: number
  anchor: JointName
  /** Supports that cannot move during the whole movement. */
  fixed: JointName[]
  /** `poses[0]` is the initial one. Only one = an exercise that is held. */
  poses: Pose[]
  gear: Gear[]
  /** Area to protect: a joint, or a point between two (`at` from 0 to 1). */
  zone: { joint: JointName; toward?: JointName; at?: number }
}

export type Shape =
  | { type: 'line'; points: Pt[]; tone: Tone; width: number; dash?: string }
  | { type: 'circle'; center: Pt; r: number; tone: Tone; width: number; dash?: string; fill?: 'surface' | 'tone' }

/** Close-up (the foot) or view from above: each pose is the whole drawing, with the same pieces in the same order. */
export type SketchFigure = Info & {
  view: 'sketch'
  /** Where it is viewed from, to label the drawing (side and front views do not need it). */
  viewLabel?: string
  poses: Shape[][]
}

export type Figure = BodyFigure | SketchFigure
