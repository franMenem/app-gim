/* With the barbell anchored to the floor at one end. */
import type { Figure } from '../types'
import type { BodyFigure, Gear, Pose, Pt } from '../types'
import { base, move, squat } from './builders'
import { feet, lower, reps, standing, variant } from './common'
import { pallof } from './core'
import { previous } from './previous'

const bulgarian = base('Bulgarian Split Squat')

const both = (p: Pose): Pose => ({ ...p, farArm: p.arm })

/** The other end of the barbell, on the floor in front of the person. */
const PIVOT: Pt = [226, 173]

const BARBELL_END: Gear[] = [
  { kind: 'path', points: [PIVOT, 'nearHand'], width: 4, front: true },
  { kind: 'disc', at: PIVOT, r: 4, solid: true },
  { kind: 'disc', at: 'nearHand', r: 8, width: 4, front: true },
]

const lmBulgarian = variant(bulgarian, {
  name: 'Landmine Bulgarian Split Squat',
  poses: bulgarian.poses.map((p) => both({ ...p, arm: { rel: [15, 12], bend: 1 } })),
  gear: [bulgarian.gear[0], ...BARBELL_END],
  cues: ['Empeine de atrás apoyado en el banco.', 'La rodilla de adelante sigue la punta del pie.', 'Bajá controlado.'],
})

/** Raises in three positions: bottom, to the shoulder (or chest) and top. */
function lift(name: string, poses: Pose[], phases: BodyFigure['phases'], still: number, cues: string[]): BodyFigure {
  return { name, aliases: [], view: 'side', scale: 0.9, anchor: 'nearAnkle', fixed: [...feet], poses, phases, still, gear: BARBELL_END, zone: lower, cues }
}

const low: Pose = { anchor: [96, 176], torso: 56, leg: [22, -68], arm: { rel: [22, 46], bend: 1 }, farArm: [190, 180] }

const rack: Pose = { anchor: [96, 176], torso: 3, leg: [3, -5], arm: { rel: [14, -4], bend: 1 }, farArm: [188, 180] }

const top: Pose = { anchor: [96, 176], torso: 9, leg: [9, -3], arm: { rel: [34, -41], bend: 1 }, farArm: [198, 192] }

const barCleanPress = lift('Landmine Clean & Press unilateral', [low, rack, top], [
  { to: 1, seconds: 0.5, text: 'Extendé y llevala al hombro' },
  { to: 1, seconds: 0.4, text: 'Recibí en el hombro' },
  { to: 2, seconds: 0.5, text: 'Empujá arriba y adelante' },
  { to: 2, seconds: 0.5, text: 'Brazo estirado' },
  { to: 1, seconds: 1, text: 'Bajá al hombro' },
  { to: 0, seconds: 1.2, text: 'Volvé abajo controlando' },
], 2, ['Espalda neutra al agacharte.', 'Explotá desde las piernas y la cadera.', 'Hacé los dos lados.'])

const clean = lift('Landmine Clean unilateral', [low, rack], [
  { to: 1, seconds: 0.45, text: 'Tirón explosivo al hombro' },
  { to: 1, seconds: 0.8, text: 'Recibí con el codo abajo' },
  { to: 0, seconds: 1.4, text: 'Volvé abajo controlando' },
  { to: 0, seconds: 0.5, text: 'Espalda neutra' },
], 1, ['Espalda neutra al agacharte.', 'La fuerza sale de piernas y cadera, no del brazo.', 'Hacé los dos lados.'])

/* Curl with the end of the barbell: the elbow stays still. */
const lmCurl = move(
  'Landmine Curl unilateral',
  { ...standing(118), arm: [172, 148], farArm: [186, 180] },
  { ...standing(118), arm: [172, 40], farArm: [186, 180] },
  [1.2, 0.4, 2.5], ['Subí sin mover el codo', 'Apretá arriba', 'Bajá controlado'],
  BARBELL_END,
  ['Codo pegado al cuerpo y quieto.', 'Sin balancear el tronco.', 'Hacé los dos lados.'],
  { aliases: ['Landmine Curl unilateral (un brazo)'], fixed: [...feet, 'nearElbow'], zone: { joint: 'nearElbow' } },
)

const rotationGear: Gear[] = [
  { kind: 'path', points: [[120, 176], 'nearHand'], width: 4, front: true },
  { kind: 'disc', at: [120, 176], r: 4, solid: true, front: true },
  { kind: 'disc', at: 'nearHand', r: 9, width: 4, front: true },
]

function rotation(name: string, seconds: number, poses: Pose[], cues: string[], aliases: string[] = []): BodyFigure {
  return {
    name,
    aliases,
    view: 'front',
    anchor: 'hip',
    fixed: ['nearAnkle', 'farAnkle'],
    poses,
    phases: [
      { to: 1, seconds: seconds / 2, text: 'Pasala por arriba', linear: true },
      { to: 2, seconds: seconds / 2, text: 'Hasta el otro costado', linear: true },
      { to: 2, seconds: 0.3, text: 'Frená la barra' },
      { to: 1, seconds: seconds / 2, text: 'Volvé girando', linear: true },
      { to: 0, seconds: seconds / 2, text: 'Volvé girando', linear: true },
      { to: 0, seconds: 0.3, text: 'Frená la barra' },
    ],
    still: 0,
    gear: rotationGear,
    zone: lower,
    cues,
  }
}

/* Rotation: front view, with the barbell anchored to the floor in front and the hands tracing an arc. */
const rotationPose = (x: number, y: number, hipY: number, torso: number): Pose => ({
  anchor: [120 + (x - 120) / 6, hipY], torso, leg: { to: [144, 174], bend: -1 }, farLeg: { to: [96, 174], bend: 1 },
  foot: 100, farFoot: 260, arm: { to: [x + 3, y], bend: -1 }, farArm: { to: [x - 3, y], bend: 1 },
})

const WIDE = [rotationPose(90, 90, 93, -8), rotationPose(120, 37, 93, 0), rotationPose(150, 90, 93, 8)]

const rotationCues = ['Girá desde la cadera; los brazos acompañan.', 'Abdomen firme y espalda neutra.', 'Frená la barra antes de volver.']

const fullTwist = rotation('Landmine Full Contact Twist', 1.6, WIDE, rotationCues, ['Landmine Rotation (Full Contact Twist)'])

const fastTwist = rotation('Landmine Full Contact Twist (rápido)', 1, WIDE, ['Más rápido, con la misma técnica.', 'Girá desde la cadera.', 'Frená la barra antes de volver.'])

const meadowsStand = { anchor: [100, 176] as Pt, torso: 70, neck: 76, leg: [12, -42] as [number, number], farArm: { rel: [16, 40] as Pt, bend: 1 as const } }

const meadows = move(
  'Landmine Meadows Row (un brazo)',
  { ...meadowsStand, arm: { rel: [6, 52], bend: 1 } },
  { ...meadowsStand, arm: { rel: [-16, 22], bend: 1 } },
  [0.8, 0.4, 2], ['Codo hacia la cadera', 'Apretá la espalda', 'Bajá lento'],
  BARBELL_END,
  ['Espalda neutra y tronco quieto.', 'Llevá el codo hacia la cadera.', 'No gires el tronco para subir.'],
)

const pallofBar = pallof('Landmine Pallof Press (anti-rotación)', 'two', 7, ['La barra tira de costado: no te dejes girar.', 'Estirá los brazos y volvé despacio.', 'Glúteo y abdomen apretados.'])

const pressBoth = lift('Landmine Press bilateral (ambas manos)', [both({ ...rack, arm: { rel: [16, 4], bend: 1 } }), both(top)],
  reps(1.2, 0.4, 2, ['Empujá arriba y adelante', 'Brazos estirados', 'Bajá controlado']), 1,
  ['Las dos manos en la punta de la barra.', 'Abdomen apretado: no arquees la espalda.', 'Sin impulso de piernas.'])

const lmRdl = move(
  'Landmine RDL (mismo peso)',
  { ...standing(100), arm: { rel: [10, 50], bend: 1 } },
  { ...standing(100), torso: 72, leg: [6, -28], arm: { rel: [4, 52], bend: 1 } },
  [3, 0.5, 1.2], ['Cadera atrás en 3 segundos', 'Sentí los isquios', 'Cerrá con el glúteo'],
  BARBELL_END,
  ['Espalda neutra: si se redondea, la serie termina ahí.', 'Rodillas apenas flexionadas.', 'La punta de la barra cerca de las piernas.'],
  { aliases: ['Landmine RDL (Romanian Deadlift)'] },
)

const lunge = previous('Estocada reversa con mancuernas')

const lmLunge = variant(lunge, {
  name: 'Landmine Reverse Lunge',
  poses: lunge.poses.map((p) => both({ ...p, arm: { rel: [15, 12], bend: 1 } })),
  gear: BARBELL_END,
  cues: ['Paso atrás, con la barra al pecho.', 'El pie de adelante entero apoyado.', 'La rodilla sigue la punta del pie.'],
})

const SHORT = [rotationPose(96, 80, 93, -5), rotationPose(120, 39, 93, 0), rotationPose(144, 80, 93, 5)]

const midRotation = rotation('Landmine Rotation (medio)', 2, SHORT, rotationCues)

const explosiveRotation = rotation('Landmine Rotation explosiva', 0.8, WIDE, ['Máxima velocidad, sin perder la postura.', 'Girá desde la cadera.', 'Frená la barra antes de volver.'], ['Landmine Rotation explosiva (máxima velocidad)'])

const hinge = previous('RDL a una pierna con mancuerna')

const lmOneLegRdl = variant(hinge, {
  name: 'Landmine Single Leg RDL',
  poses: hinge.poses.map((p) => ({ ...p, arm: { rel: [6, 51], bend: 1 }, farArm: [180, 180] })),
  gear: BARBELL_END,
  cues: ['Espalda neutra; la cadera no se abre.', 'Rodilla de apoyo apenas flexionada.', 'Hacé los dos lados.'],
})

/** With both hands on the end of the barbell, against the chest. */
const atChest = { arm: { rel: [15, 13] as Pt, bend: 1 as const } }

const lmSquat = variant(squat, {
  name: 'Landmine Squat',
  aliases: ['Landmine Squat (sentadilla con landmine)'],
  poses: squat.poses.map((p) => ({ ...p, ...atChest })),
  gear: BARBELL_END,
  cues: ['Punta de la barra contra el pecho, con las dos manos.', 'Las rodillas siguen la punta del pie.', 'Bajá en 3 segundos.'],
})

const thrusterLow: Pose = both({ ...squat.poses[1], anchor: [96, 176], arm: { rel: [15, 13], bend: 1 } })

const thruster = lift('Landmine Squat to Press (Thruster)', [
  both({ ...rack, arm: { rel: [15, 11], bend: 1 } }),
  thrusterLow,
  both(top),
], [
  { to: 1, seconds: 2, text: 'Sentadilla controlada' },
  { to: 2, seconds: 0.7, text: 'Subí y empujá en un solo movimiento' },
  { to: 2, seconds: 0.5, text: 'Brazos estirados' },
  { to: 0, seconds: 1, text: 'Volvé al pecho' },
], 1, ['Las rodillas siguen la punta del pie.', 'El empuje arranca en las piernas.', 'Abdomen apretado: no arquees la espalda.'])

export const ANCHORED_BAR: Figure[] = [
  lmBulgarian, barCleanPress, clean, lmCurl, fullTwist, fastTwist, meadows, pallofBar, pressBoth, lmRdl, lmLunge, midRotation, explosiveRotation, lmOneLegRdl, lmSquat, thruster,
]
