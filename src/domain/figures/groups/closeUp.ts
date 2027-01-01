/*
 * Close-ups of the foot, from the side and seen from the inside (heel on the left, toes on the right, floor at y=170),
 * and the views from above. Each pose is the whole drawing, with the same pieces in the same order.
 */
import type { Phase, Pt, Shape, SketchFigure, Tone } from '../types'
import { reps } from './common'

export const FROM_ABOVE = 'Visto desde arriba'
const FOOT_CLOSEUP = 'Primer plano del pie'

export const stroke = (tone: Tone, width: number, ...points: Pt[]): Shape => ({ type: 'line', points, tone, width })
export const ring = (tone: Tone, width: number, center: Pt, r: number, fill?: 'surface' | 'tone', dash?: string): Shape =>
  ({ type: 'circle', center, r, tone, width, fill, dash })
export const arrow = (from: Pt, to: Pt, tone: Tone = 'care'): Shape => {
  const angle = Math.atan2(to[1] - from[1], to[0] - from[0])
  const wing = (side: number): Pt => [to[0] - 9 * Math.cos(angle + side), to[1] - 9 * Math.sin(angle + side)]
  return stroke(tone, 3, from, to, wing(0.6), to, wing(-0.6))
}

const floor = stroke('floor', 2, [22, 170], [224, 170])

type Sole = {
  /** Height of the arch above the floor. */
  arch?: number
  /** How far the heel moves toward the toes. */
  heel?: number
  /** Height of the whole sole above the floor. */
  lift?: number
}

/** Leg and foot up to the base of the toes. */
export function foot({ arch = 9, heel = 0, lift = 0 }: Sole = {}): Shape {
  const y = (value: number): number => value - lift
  return stroke('body', 5,
    [70, y(36)], [76 + heel * 0.6, y(112)], [64 + heel, y(142)], [68 + heel, y(160)], [82 + heel, y(166)],
    [104 + heel * 0.6, y(166 - arch * 0.7)], [126 + heel * 0.3, y(166 - arch)], [146, y(166 - arch * 0.6)], [164, y(166)],
    [170, y(150)], [142 + heel * 0.1, y(132 - arch * 0.7)], [116 + heel * 0.4, y(106 - arch * 0.4)], [104 + heel * 0.6, y(36)])
}

/** The five toes together, from the front of the sole to `tip`. */
export const toes = (tip: Pt, mid: Pt, lift = 0): Shape => stroke('body', 8, [166, 159 - lift], mid, tip)

function closeup(name: string, poses: Shape[][], phases: Phase[], cues: string[], aliases: string[] = [], viewLabel = FOOT_CLOSEUP): SketchFigure {
  return { name, aliases, view: 'sketch', viewLabel, poses, phases, still: 1, cues }
}

/* ── intrinsic foot ── */

const flatToes = toes([208, 165], [188, 162])
const doming = (arch: number, heel: number, extra: Shape[]): Shape[] => [
  floor, ...extra, foot({ arch, heel }), flatToes,
  arrow([126, 196 - arch * 0.5], [126, 182 - arch * 0.5]),
  arrow([44, 180], [44 + 8 + heel, 180]),
]
const towelUnderToes = stroke('gear', 4, [160, 168], [218, 168])

const shortCues = ['Acortá el pie elevando el arco.', 'Sin enroscar los dedos.', 'Aguantá 5 segundos.']
const shortFoot = (name: string, extra: Shape[], aliases: string[] = []) =>
  closeup(name, [doming(8, 0, extra), doming(30, 14, extra)], reps(1, 5, 1, ['Subí el arco', 'Aguantá 5 segundos', 'Aflojá']), shortCues, aliases)

/** `big` and `rest` are the height of the tip of the big toe and of the other four. */
const yoga = (big: number, rest: number): Shape[] => [
  floor, foot(),
  stroke('far', 6, [166, 158], [186, (158 + rest) / 2], [204, rest]),
  stroke('gear', 10, [166, 158], [188, (158 + big) / 2 - 3], [210, big]),
  arrow([224, 160], [224, big < rest ? 130 : 160]),
]

const toeYoga = closeup(
  'Toe Yoga (dedo gordo vs resto)',
  [yoga(126, 165), yoga(165, 130)],
  [
    { to: 0, seconds: 2, text: 'Sube el gordo, los otros quietos' },
    { to: 1, seconds: 1, text: 'Cambiá' },
    { to: 1, seconds: 2, text: 'Suben los otros, el gordo quieto' },
    { to: 0, seconds: 1, text: 'Cambiá' },
  ],
  ['Separá el control del dedo gordo y los demás.', 'El arco quieto, sin rodar el pie.'],
  ['Toe Yoga', 'Toe yoga sentado'],
)

/** The towel: with `gathered` from 0 to 1 it bunches up under the toes. */
function towel(gathered: number): Shape {
  const points: Pt[] = Array.from({ length: 11 }, (_, i) => {
    const x = 158 + i * (7 - gathered * 2.6)
    return [x, 168 - (i % 2 === 1 ? gathered * 12 : 0)]
  })
  return stroke('gear', 4, ...points)
}
const weight = (x: number): Shape => stroke('gear', 4, [x, 166], [x, 146], [x + 18, 146], [x + 18, 166], [x, 166])

function scrunch(name: string, weighted: boolean, cues: string[], aliases: string[] = []): SketchFigure {
  const pose = (gathered: number): Shape[] => {
    const end = 158 + 10 * (7 - gathered * 2.6)
    return [
      floor, towel(gathered), ...(weighted ? [weight(end - 16)] : []), foot({ lift: 5 }),
      gathered ? toes([188, 164], [186, 146], 5) : toes([208, 160], [188, 155], 5),
      arrow([220, 120], [190, 120]),
    ]
  }
  return closeup(name, [pose(0), pose(1)], reps(1, 0.6, 0.8, ['Agarrá la toalla con los dedos', 'Traela hacia vos', 'Estirá los dedos']), cues, aliases)
}

function marbles(): SketchFigure {
  const pose = (up: number): Shape[] => [
    floor, ring('gear', 3, [214, 163], 6, 'tone'), ring('gear', 3, [230, 163], 6, 'tone'),
    foot({ lift: 8 }), up ? toes([190, 140], [188, 154], 8) : toes([206, 162], [188, 154], 8),
    ring('gear', 3, [196, up ? 150 : 163], 6, 'tone'),
  ]
  return closeup('Recoger canicas con los dedos del pie', [pose(0), pose(1)], reps(1, 0.8, 1, ['Agarrá una canica', 'Levantala', 'Soltala']), ['Movimiento lento, solo con los dedos.', 'El talón queda apoyado.'])
}

/* ── ball or bottle under the sole ── */

export type Roller = 'ball' | 'tennis' | 'bottle' | 'towel'

/** What rolls, centered at `center`. */
export function under(kind: Roller, [x, y]: Pt, r: number): Shape[] {
  if (kind === 'towel') return [stroke('gear', 4, [x - r, y - 3], [x + r, y - 3]), stroke('gear', 4, [x - r, y + 4], [x + r, y + 4], [x + r + 3, y], [x + r, y - 3])]
  const ball = ring('gear', 4, [x, y], r)
  if (kind === 'ball') return [ball, ring('gear', 2, [x, y], 2, 'tone')]
  if (kind === 'tennis') return [ball, stroke('gear', 2, [x - r * 0.8, y - r * 0.4], [x - r * 0.2, y], [x - r * 0.8, y + r * 0.4]), stroke('gear', 2, [x + r * 0.8, y - r * 0.4], [x + r * 0.2, y], [x + r * 0.8, y + r * 0.4])]
  // frozen bottle seen end-on: a snowflake inside
  return [ball, ...[0, 60, 120].map((a) => {
    const [dx, dy] = [Math.cos((a * Math.PI) / 180) * r * 0.65, Math.sin((a * Math.PI) / 180) * r * 0.65]
    return stroke('gear', 2, [x - dx, y - dy], [x + dx, y + dy])
  })]
}

function rolling(name: string, kind: Roller, cues: string[], aliases: string[] = []): SketchFigure {
  const pose = (x: number): Shape[] => [
    floor, ...under(kind, [x, 155], 13), foot({ lift: 28, arch: 6 }), toes([206, 134], [188, 134], 28),
    arrow([120, 188], [88, 188], 'gear'), arrow([120, 188], [152, 188], 'gear'),
  ]
  return closeup(name, [pose(162), pose(100)], reps(2.5, 0.3, 2.5, ['Rodá hacia el talón', 'Frená si molesta', 'Volvé hacia los dedos']), cues, aliases)
}

const rollCues = ['Presión moderada recorriendo el arco.', 'No busques dolor fuerte.']

/* ── ankle circles ── */

/** The foot turns around the ankle; `toe` is where it points. */
function ankleAt(toe: Pt): Shape[] {
  const ankle: Pt = [100, 104]
  const length = Math.hypot(toe[0] - ankle[0], toe[1] - ankle[1])
  const [ux, uy] = [(toe[0] - ankle[0]) / length, (toe[1] - ankle[1]) / length]
  /** At `along` from the ankle toward the tip and `down` toward the sole side. */
  const at = (along: number, down: number): Pt => [ankle[0] + ux * along - uy * down, ankle[1] + uy * along + ux * down]
  return [
    ring('floor', 2, [166, 112], 36, undefined, '4 5'),
    stroke('body', 6, [30, 52], at(-4, -10)),
    stroke('body', 5, [22, 72], at(-14, 4)),
    stroke('body', 5, at(-4, -10), at(18, -8), at(length, -2), at(length - 2, 7), at(length * 0.6, 12), at(12, 15), at(-10, 17), at(-16, 9), at(-14, 4)),
    ring('gear', 3, toe, 5, 'tone'),
    arrow([190, 76], [202, 100]),
  ]
}
const circleSteps = ['Punta arriba', 'Hacia afuera', 'Punta abajo', 'Hacia adentro']
const ankleCars: SketchFigure = {
  name: 'CARs de tobillo',
  aliases: ['Círculos de tobillo sentado con la pierna estirada'],
  view: 'sketch',
  viewLabel: FOOT_CLOSEUP,
  poses: ([[166, 76], [202, 112], [166, 148], [134, 112]] as Pt[]).map(ankleAt),
  phases: [1, 2, 3, 0].map((to, i) => ({ to, seconds: 1.5, text: circleSteps[i], linear: true })),
  still: 0,
  cues: ['Círculos máximos y lentos, en los dos sentidos.', 'La pierna quieta: solo se mueve el tobillo.'],
}

/* ── views from above ── */

/** Frog: knees wide and fixed; the hips move back and return. */
function frogPose(back: number): Shape[] {
  const hip = 112 + back
  return [
    stroke('far', 6, [56, 132], [56, 180], [50, 188]), stroke('far', 6, [184, 132], [184, 180], [190, 188]),
    stroke('body', 6, [56, 132], [108, hip], [132, hip], [184, 132]),
    stroke('body', 6, [120, hip], [120, hip - 50]),
    stroke('body', 5, [96, hip - 50], [144, hip - 50]),
    stroke('body', 4, [96, hip - 50], [86, 62], [88, 32]), stroke('body', 4, [144, hip - 50], [154, 62], [152, 32]),
    ring('body', 4, [120, hip - 68], 14, 'surface'),
    arrow([210, 118], [210, 82], 'gear'), arrow([210, 118], [210, 154], 'gear'),
  ]
}
const frog = closeup(
  'Frog stretch con balanceo',
  [frogPose(0), frogPose(34)],
  reps(2, 1, 2, ['Cadera atrás', 'Sentí los aductores', 'Volvé adelante']),
  ['Rodillas anchas, sobre algo blando.', 'Mecete despacio, sin forzar.', 'Espalda neutra.'],
  ['Frog stretch'],
  FROM_ABOVE,
)

/** Pancake: legs apart; the torso goes forward (upward in the drawing). */
function pancakePose(out: number): Shape[] {
  const chest = 150 - out * 58
  return [
    stroke('gear', 3, [96, 146], [144, 146], [144, 184], [96, 184], [96, 146]),
    stroke('body', 6, [36, 96], [108, 166], [132, 166], [204, 96]),
    stroke('body', 8, [36, 96], [30, 82]), stroke('body', 8, [204, 96], [210, 82]),
    stroke('body', 6, [120, 166], [120, chest]),
    stroke('body', 4, [100, chest], [140, chest]),
    stroke('body', 4, [100, chest], [96, chest - 22], [108, chest - 42]), stroke('body', 4, [140, chest], [144, chest - 22], [132, chest - 42]),
    ring('body', 4, [120, chest - 14], 14, 'surface'),
    arrow([218, 170], [218, 130]),
  ]
}
const pancake = closeup(
  'Pancake con soporte (sentado, piernas abiertas)',
  [pancakePose(0), pancakePose(1)],
  reps(4, 4, 3, ['Pecho adelante', 'Respirá y sostené', 'Volvé despacio']),
  ['Inclinate con la columna larga.', 'Sentate sobre un soporte si la espalda se redondea.', 'Rodillas apuntando al techo.'],
  ['Pancake sentado sobre un almohadón', 'Pancake'],
  FROM_ABOVE,
)

/* ── 90/90 seen from above: the two legs form a pinwheel that passes from one side to the other ── */

type Leg = [knee: Pt, ankle: Pt]

function from9090(right: Leg, left: Leg, handsBack: boolean): Shape[] {
  const arm = (sign: 1 | -1): Shape =>
    handsBack
      ? stroke('body', 4, [120 + sign * 24, 134], [120 + sign * 34, 156], [120 + sign * 38, 178])
      : stroke('body', 4, [120 + sign * 24, 134], [120 + sign * 22, 112], [120 + sign * 5, 104])
  return [
    stroke('far', 6, [108, 138], ...left),
    stroke('body', 6, [132, 138], ...right),
    stroke('far', 9, left[1], [left[1][0] - 2, left[1][1] - 10]),
    stroke('body', 9, right[1], [right[1][0] + 2, right[1][1] - 10]),
    stroke('body', 6, [108, 138], [132, 138]),
    stroke('body', 5, [96, 134], [144, 134]),
    arm(1), arm(-1),
    ring('body', 4, [120, 132], 14, 'surface'),
    stroke('body', 4, [115, 118], [120, 111], [125, 118]),
  ]
}

const RIGHT_FRONT: [Leg, Leg] = [[[164, 96], [108, 74]], [[52, 138], [60, 188]]]
const KNEES_UP: [Leg, Leg] = [[[170, 100], [160, 156]], [[70, 100], [80, 156]]]
const LEFT_FRONT: [Leg, Leg] = [[[188, 138], [180, 188]], [[76, 96], [132, 74]]]

function transitions(name: string, handsBack: boolean, cues: string[], aliases: string[] = []): SketchFigure {
  return {
    name,
    aliases,
    view: 'sketch',
    viewLabel: FROM_ABOVE,
    poses: [RIGHT_FRONT, KNEES_UP, LEFT_FRONT].map(([right, left]) => from9090(right, left, handsBack)),
    phases: [
      { to: 1, seconds: 1.5, text: 'Subí las rodillas', linear: true },
      { to: 2, seconds: 1.5, text: 'Dejalas caer al otro lado', linear: true },
      { to: 2, seconds: 1, text: 'Sentado alto' },
      { to: 1, seconds: 1.5, text: 'Subí las rodillas', linear: true },
      { to: 0, seconds: 1.5, text: 'Dejalas caer al otro lado', linear: true },
      { to: 0, seconds: 1, text: 'Sentado alto' },
    ],
    still: 0,
    cues,
  }
}

export const CLOSE_UPS: SketchFigure[] = [
  shortFoot('Short Foot (pie corto), sentado → de pie', [], ['Short Foot', 'Short foot solo sentado']),
  shortFoot('Doming del pie con los dedos apoyados sobre una toalla', [towelUnderToes]),
  toeYoga,
  scrunch('Arrastre de toalla con los dedos', true, ['Trabajan los dedos, el talón no se mueve.', 'Un largo de toalla, sin apuro.'], ['Arrastre de toalla']),
  scrunch('Arrastre de toalla sin peso encima', false, ['Trabajan los dedos, el talón no se mueve.', 'Hasta 3/10 de dolor está permitido.']),
  marbles(),
  rolling('Pelota en planta + hielo si molesta', 'ball', [...rollCues, 'Opcional: botella congelada al terminar.'], ['Pelota en planta', 'Pelota lacrosse en planta']),
  rolling('Botella congelada rodada bajo la planta', 'bottle', ['Rodá la botella recorriendo el arco.', 'Presión moderada, sin dolor fuerte.']),
  rolling('Pelota de tenis bajo la planta', 'tennis', rollCues),
  ankleCars, frog, pancake,
  transitions('90/90 transitions', false, ['Sin manos si se puede.', 'Lento, sin forzar la rodilla.', 'Espalda larga.']),
  transitions('90/90 con las manos apoyadas atrás', true, ['Manos atrás para sostenerte.', 'Lento, sin forzar la rodilla.'], ['Rotación interna y externa de cadera sentado (limpiaparabrisas)']),
]
