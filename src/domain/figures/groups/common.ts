/* Coordenadas en un viewBox de 240×200 con el piso en y=180; de costado, la persona mira a la derecha. */
import { LENGTHS, solve } from '../kinematics'
import { mixPose } from '../timeline'
import type { BodyFigure, Gear, Phase, Pose, Pt, Spot } from '../types'

export const lower = { joint: 'hip', toward: 'shoulder', at: 0.35 } as const
export const feet: ['nearAnkle', 'farAnkle'] = ['nearAnkle', 'farAnkle']
export const hands: ['nearHand', 'farHand'] = ['nearHand', 'farHand']

/** De pie, casi derecho: el arranque de sentadillas y bisagras. */
export const standing = (x: number): Pose => ({ anchor: [x, 176], torso: 2, leg: [2, -3], arm: { rel: [0, 53.9], bend: 1 } })

/** Ida y vuelta: baja (o va) en `down`, frena `hold` y vuelve en `up`. */
export const reps = (down: number, hold: number, up: number, texts: [string, string, string]): Phase[] => [
  { to: 1, seconds: down, text: texts[0] },
  { to: 1, seconds: hold, text: texts[1] },
  { to: 0, seconds: up, text: texts[2] },
  { to: 0, seconds: 0.6, text: texts[2] },
]

/** Una sola pose sostenida. */
export const hold = (seconds: number, text: string): Phase[] => [{ to: 0, seconds, text }]

/** La misma figura con otro implemento o apoyo, para las alternativas de la rutina. */
export function variant<T extends BodyFigure>(base: T, changes: Partial<Omit<BodyFigure, 'view'>> & { name: string; cues: string[] }): T {
  return { ...base, aliases: [], ...changes }
}

/** Dónde pasa la pierna (cadera→rodilla→tobillo) a la altura `y`. */
function legAt(y: number, hip: Pt, knee: Pt, ankle: Pt): number {
  const [a, b] = y < knee[1] ? [hip, knee] : [knee, ankle]
  return a[0] + ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1])
}

/** La pose con el brazo estirado y la barra a `gap` por delante de la pierna. */
function barOnLeg(pose: Pose, gap: number): Pose {
  const probe: BodyFigure = { name: '', aliases: [], view: 'side', anchor: 'nearAnkle', fixed: [], poses: [pose], phases: [], still: 0, gear: [], zone: { joint: 'hip' }, cues: [] }
  const s = solve(probe, pose)
  const reach = LENGTHS.upperArm + LENGTHS.forearm
  /** Cuánto queda la mano por delante de la pierna con el brazo a `angle` grados. */
  const ahead = (angle: number) => {
    const r = (angle * Math.PI) / 180
    const hand: Pt = [s.shoulder[0] + Math.sin(r) * reach, s.shoulder[1] - Math.cos(r) * reach]
    return hand[0] - legAt(hand[1], s.nearHip, s.nearKnee, s.nearAnkle)
  }
  // a mayor ángulo, la mano queda más atrás: se busca el punto por bisección
  let [low, high] = [120, 240]
  for (let i = 0; i < 30; i++) {
    const middle = (low + high) / 2
    if (ahead(middle) > gap) low = middle
    else high = middle
  }
  return { ...pose, arm: [low, low], farArm: [low, low] }
}

/** Bisagra con la barra pegada a la pierna: posiciones intermedias para que no se separe en el camino. */
export function barPath(top: Pose, bottom: Pose, times: [number, number, number], texts: [string, string, string]): { poses: Pose[]; phases: Phase[]; still: number } {
  const steps = 6
  const [down, pause, up] = times
  const poses = Array.from({ length: steps + 1 }, (_, i) => barOnLeg(mixPose({ ...top, arm: [180, 180] }, { ...bottom, arm: [180, 180] }, i / steps), 4.5))
  // cada tramo dura lo que corresponde para arrancar y frenar suave
  const share = (i: number) => (Math.acos(1 - (2 * (i + 1)) / steps) - Math.acos(1 - (2 * i) / steps)) / Math.PI
  const leg = (to: number, total: number, index: number, text: string): Phase => ({ to, seconds: total * share(index), text, linear: true })
  return {
    poses,
    phases: [
      ...Array.from({ length: steps }, (_, i) => leg(i + 1, down, i, texts[0])),
      { to: steps, seconds: pause, text: texts[1] },
      ...Array.from({ length: steps }, (_, i) => leg(steps - 1 - i, up, i, texts[2])),
      { to: 0, seconds: 0.6, text: texts[2] },
    ],
    still: steps,
  }
}

/** El mismo ángulo en el otro lado, para las vistas de frente. */
export const mirrored = ([a, b]: [number, number]): [number, number] => [360 - a, 360 - b]

/** De pie visto de frente, con la cadera en (120, 90). `arm` y los cambios valen para los dos lados. */
export function front(arm: [number, number] = [176, 178], changes: Partial<Pose> = {}): Pose {
  return { anchor: [120, 90], torso: 0, leg: [-4, -4], farLeg: [4, 4], foot: 100, farFoot: 260, arm, farArm: mirrored(arm), ...changes }
}

/** Una mancuerna parada (agarre neutro visto de costado, o sostenida contra el pecho). */
export const upright = (at: 'nearHand' | 'farHand' = 'nearHand'): Gear[] => [
  { kind: 'path', points: [{ at, dy: -8 }, { at, dy: 8 }], front: true },
  { kind: 'path', points: [{ at, dx: -5, dy: -8 }, { at, dx: 5, dy: -8 }], width: 5, front: true },
  { kind: 'path', points: [{ at, dx: -5, dy: 8 }, { at, dx: 5, dy: 8 }], width: 5, front: true },
]

/** Un poste con su polea en `at`, y el cable hasta la articulación. */
export const pulley = (at: Pt, to: Spot, post: number): Gear[] => [
  { kind: 'path', points: [[post, Math.min(at[1], 100) - 8], [post, 178]], width: 4 },
  { kind: 'path', points: [[post, at[1]], at] },
  { kind: 'disc', at, r: 4 },
  { kind: 'path', points: [at, to], width: 2, front: true },
]

/** Un poste sin polea: el ancla de una banda. */
export const anchoredBand = (at: Pt, to: Spot, post: number): Gear[] => [
  { kind: 'path', points: [[post, Math.min(at[1], 100) - 8], [post, 178]], width: 6 },
  { kind: 'path', points: [[post, at[1]], at, to], width: 3, front: true },
]

/**
 * Una pierna dada por dónde quedan cadera, rodilla y tobillo: saca los ángulos y el escorzo
 * (lo que se ve más corto es porque la rodilla apunta hacia quien mira).
 */
export function legThrough(hip: Pt, knee: Pt, ankle: Pt, scale = 1): { spec: [number, number]; short: [number, number] } {
  const angle = (from: Pt, to: Pt) => (Math.atan2(to[0] - from[0], from[1] - to[1]) * 180) / Math.PI
  const length = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1])
  return {
    spec: [angle(ankle, knee), angle(knee, hip)],
    short: [length(ankle, knee) / (LENGTHS.shin * scale), length(knee, hip) / (LENGTHS.thigh * scale)],
  }
}
