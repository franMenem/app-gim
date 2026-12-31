/* Con el peso del cuerpo, bandas o anillas. */
import type { Figure } from '../types'
import type { BodyFigure, Gear, Pose, Pt } from '../types'
import { move, squat } from './builders'
import { anchoredBand, feet, lower, reps, standing, upright, variant } from './common'
import { explosive } from './pushUps'
import { overheadDumbbell } from './freeWeights'
import { previous } from './previous'
import { wallSit } from './knee'

const abduction = (leg: [number, number], torso: number): Pose => ({
  anchor: [112, 174], torso, leg, farLeg: [3, 3], foot: 100, farFoot: 260, arm: [172, 182], farArm: { to: [66, 74], bend: 1 },
})

const standingAbduction: BodyFigure = {
  name: 'Abducción de cadera de pie con banda',
  aliases: [],
  view: 'front',
  anchor: 'farAnkle',
  fixed: ['farAnkle'],
  poses: [abduction([-5, -5], 0), abduction([-36, -36], -6)],
  phases: reps(1.5, 0.6, 2, ['Abrí la pierna', 'Frená', 'Volvé lento']),
  still: 1,
  gear: [{ kind: 'wall', x: 60 }, { kind: 'path', points: ['farAnkle', 'nearAnkle'], width: 3, front: true }],
  zone: { joint: 'nearHip' },
  cues: ['El tronco casi no se inclina.', 'La punta del pie mira al frente.', 'Agarrate de algo firme.'],
}

const benchDip = previous('Fondos en banco con disco sobre las piernas')

const plainBenchDip = variant(benchDip, {
  name: 'Dips banco',
  gear: [benchDip.gear[0]],
  cues: benchDip.cues,
})

const chin = previous('Dominadas supinas agarre cerrado (chin-ups)')

const closeChin = variant(chin, {
  name: 'Dominadas o jalón agarre cerrado',
  cues: ['Manos juntas en la barra.', 'Bajá en 3 segundos hasta estirar los brazos.', 'Sin balanceo.'],
})

const sideLie = { anchor: [104, 166] as Pt, torso: -90, neck: -86, farLeg: [-90, -90] as [number, number], foot: 90, farFoot: 100, arm: [110, 100] as [number, number], farArm: [262, 100] as [number, number] }

const sideLegRaise = move(
  'Elevación lateral de pierna acostado de lado',
  { ...sideLie, leg: [-90, -90] },
  { ...sideLie, leg: [-122, -122] },
  [1.5, 0.6, 2], ['Subí la pierna de arriba', 'Frená arriba', 'Bajá lento'],
  [], ['Pierna estirada, apenas hacia atrás.', 'No ruedes la cadera.', 'La punta del pie mira al frente.'],
  { anchor: 'hip', fixed: ['hip', 'shoulder'], zone: { joint: 'nearHip' } },
)

const overheadBand = variant(overheadDumbbell, {
  name: 'Extensión tríceps overhead con banda',
  poses: overheadDumbbell.poses.map((p) => ({ ...p, farArm: p.arm })),
  fixed: [...feet, 'nearElbow', 'farElbow'],
  gear: [{ kind: 'path', points: ['nearAnkle', { at: 'hip', dx: -12 }, 'nearHand'], width: 2.5 }],
  cues: ['Pisá la banda y llevala por detrás de la espalda.', 'Codos quietos, apuntando al techo.', 'Sin forzar el codo.'],
})

const elevatedPushUp = {
  ...explosive('Flexiones explosivas con los empeines apoyados en un banco', false, [
    'Empeines apoyados en el banco, cuerpo en una línea.',
    'Las manos despegan del piso en cada repetición.',
    'Aterrizá con los codos blandos.',
  ], 141, [{ kind: 'bench', from: [20, 145], to: [56, 145] }]),
}

const SEAT: Pt = [78, 134]

const onSeat: Pose = { anchor: [SEAT[0] + 42, 176], torso: 8, leg: [0, -90], arm: { rel: [13, 15], bend: 1 } }

const seatStand: BodyFigure = {
  name: 'Levantada explosiva desde un banco con mancuerna al pecho, sin saltar',
  aliases: [],
  view: 'side',
  anchor: 'nearAnkle',
  fixed: [...feet],
  poses: [onSeat, { ...onSeat, torso: 36 }, { ...standing(SEAT[0] + 42), torso: 2, arm: { rel: [13, 15], bend: 1 } }],
  phases: [
    { to: 0, seconds: 0.8, text: 'Quieto, sentado' },
    { to: 1, seconds: 0.5, text: 'Pecho adelante' },
    { to: 2, seconds: 0.45, text: 'Parate explosivo, sin saltar' },
    { to: 2, seconds: 0.5, text: 'Cadera estirada' },
    { to: 1, seconds: 1.5, text: 'Sentate despacio' },
    { to: 0, seconds: 0.5, text: 'Sentate despacio' },
  ],
  still: 1,
  gear: [{ kind: 'bench', from: [58, 140], to: [90, 140] }, ...upright()],
  zone: { joint: 'nearKnee' },
  cues: ['Los pies no se despegan del piso.', 'Las rodillas siguen la punta del pie.', 'Sentate despacio, sin dejarte caer.'],
}

const pullHinge = { anchor: [112, 176] as Pt }

const pullThrough = move(
  'Pull-through con banda',
  { ...pullHinge, torso: 68, leg: [8, -34], arm: { rel: [-24, 46], bend: 1 } },
  { ...pullHinge, torso: -2, leg: [2, -3], arm: { rel: [6, 52], bend: 1 } },
  [1, 0.8, 2], ['Cadera adelante', 'Apretá el glúteo', 'Cadera atrás'],
  anchoredBand([36, 162], 'nearHand', 30),
  ['Es una bisagra de cadera, no una sentadilla.', 'Los brazos no tiran: acompañan.', 'Espalda neutra.'],
)

const rowPose = (a: number, ankle: Pt, hand: Pt): Pose => ({ anchor: ankle, torso: a, leg: [a, a], foot: 40, arm: { to: hand, bend: 1 } })

const rings = (name: string, ankle: Pt, hand: Pt, angles: [number, number], gear: Gear[], cues: string[]): BodyFigure => ({
  name,
  aliases: [],
  view: 'side',
  anchor: 'nearAnkle',
  fixed: [...feet, 'nearHand'],
  poses: [rowPose(angles[0], ankle, hand), rowPose(angles[1], ankle, hand)],
  phases: reps(1, 0.6, 2, ['Pecho hacia las manos', 'Juntá las escápulas', 'Bajá controlado']),
  still: 1,
  gear,
  zone: lower,
  cues,
})

const strap = (at: Pt): Gear[] => [{ kind: 'path', points: [[at[0], 4], 'nearHand'], width: 2 }, { kind: 'disc', at: 'nearHand', r: 6, front: true }]

const raisedRow = rings('Remo invertido en anillas con los pies elevados', [196, 137], [101, 72], [-80.0, -62],
  [{ kind: 'bench', from: [178, 143], to: [216, 143] }, ...strap([101, 72])],
  ['Cuerpo en tabla, de talones a cabeza.', 'Codos cerca del cuerpo.', 'Sin hundir la cadera.'])

const lowRow = rings('Remo invertido en barra baja o anillas', [182, 174], [111, 82], [-62.0, -44],
  [{ kind: 'pullbar', at: [111, 82] }],
  ['Cuerpo en tabla, de talones a cabeza.', 'Llevá el pecho a la barra.', 'Más horizontal es más difícil.'])

const ringRow = rings('Remo unilateral en anillas', [182, 174], [111, 82], [-62.0, -44], strap([111, 82]),
  ['Un brazo tira, sin girar el tronco.', 'Cuerpo en tabla.', 'Hacé los dos lados.'])

const singleRing: BodyFigure = { ...ringRow, poses: ringRow.poses.map((p) => ({ ...(p as Pose), farArm: [150, 100] })) }

const GRIP: Pt = [172, 76]

const TRX: Gear[] = [
  { kind: 'path', points: [[GRIP[0] + 14, 6], 'nearHand'], width: 2 },
  { kind: 'disc', at: [GRIP[0] + 14, 6], r: 4, solid: true },
  { kind: 'disc', at: 'nearHand', r: 4, solid: true, front: true },
]

const boxSquat = move(
  'Sentadilla a una pierna a un cajón con apoyo en TRX',
  { anchor: [132, 176], torso: 6, leg: [3, -6], farLeg: [-26, -24], arm: { to: GRIP, bend: 1 } },
  { anchor: [132, 176], torso: 30, leg: [22, -82], farLeg: [-92, -96], arm: { to: GRIP, bend: 1 } },
  [3, 0.5, 1.5], ['Bajá en 3 segundos', 'Tocá el cajón sin sentarte', 'Subí'],
  [{ kind: 'box', x: 80, y: 138, width: 38 }, ...TRX],
  ['La rodilla sigue la punta del pie.', 'El TRX solo ayuda con el equilibrio.', 'Hacé los dos lados.'],
  { fixed: ['nearAnkle', 'nearHand'], zone: { joint: 'nearKnee' } },
)

const bodyweightPause = variant(squat, {
  name: 'Sentadilla con peso corporal y pausa de 3 seg',
  poses: [
    { ...squat.poses[0], arm: [176, 168] },
    { ...squat.poses[1], arm: [96, 90] },
  ],
  phases: reps(2, 3, 1.5, ['Bajá controlado', 'Quieto 3 segundos abajo', 'Subí']),
  gear: [],
  cues: ['Las rodillas siguen la punta del pie, sin meterse hacia adentro.', 'Talones apoyados y espalda larga.', 'Bajá hasta donde no duela.'],
})

const declineSquat = variant(squat, {
  name: 'Sentadilla en declinada (tabla de 25°) sin carga',
  anchor: 'nearToe',
  fixed: ['nearToe', 'farToe'],
  poses: [
    { anchor: [123, 177], torso: 2, leg: [8, -4], foot: 115, arm: [96, 92] },
    { anchor: [123, 177], torso: 14, leg: [34, -82], foot: 115, arm: [96, 92] },
  ],
  phases: reps(3, 0.5, 1.5, ['Bajá en 3 segundos', 'Frená sin dolor', 'Subí']),
  gear: [{ kind: 'path', points: [[94, 167], [132, 179], [94, 179], [94, 167]], width: 3 }],
  cues: ['Talones arriba sobre la tabla.', 'Bajá solo hasta donde no duela.', 'La rodilla sigue la punta del pie.'],
})

const sumo = (hip: number): Pose => ({
  anchor: [120, hip], torso: 0, leg: { to: [158, 176], bend: -1 }, farLeg: { to: [82, 176], bend: 1 }, foot: 100, farFoot: 260,
  arm: { rel: [-9, 20], bend: 1 }, farArm: { rel: [9, 20], bend: -1 },
})

const deepSumo = variant(previous('Sentadilla sumo goblet con pausa abajo'), {
  name: 'Sentadilla sumo profunda con pausa',
  poses: [sumo(101), sumo(146)],
  phases: reps(3, 3, 2, ['Bajá controlado', 'Pausa abajo', 'Subí empujando el piso']),
  gear: [],
  cues: ['Puntas afuera y rodillas siguiéndolas.', 'Bajá hasta donde los talones no se despeguen.', 'Sin dolor.'],
})

const boxStep = previous('Step-Up al cajón (rodilla a 90°)')

const frontStepUp: BodyFigure = {
  ...boxStep,
  name: 'Step-up frontal a un cajón bajo con la rodilla alineada',
  aliases: [],
  scale: 1,
  poses: [
    { anchor: [120, 101], torso: 10, leg: { to: [148, 160], bend: -1 }, farLeg: { to: [112, 174], bend: -1 }, arm: [180, 178] },
    { anchor: [146, 78], torso: 3, leg: { to: [148, 160], bend: -1 }, farLeg: { to: [140, 160], bend: -1 }, arm: [180, 178] },
  ],
  gear: [{ kind: 'box', x: 133, y: 164, width: 54 }],
  cues: ['Cajón bajo y todo el pie arriba.', 'La rodilla sigue la punta, sin irse adentro.', 'Bajá lento.'],
}

const wallSit90 = variant(wallSit(90), {
  name: 'Wall Sit isométrico',
  aliases: ['Wall Sit (cuádriceps isométrico)'],
  cues: ['Espalda apoyada y peso en los talones.', 'Si duele, subí un poco.', 'Respirá: no aguantes el aire.'],
})

export const BODYWEIGHT: Figure[] = [
  standingAbduction, plainBenchDip, closeChin, sideLegRaise, overheadBand, elevatedPushUp, seatStand, pullThrough, raisedRow, lowRow, singleRing, boxSquat, bodyweightPause, declineSquat, deepSumo, frontStepUp, wallSit90,
]
