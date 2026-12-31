/* Self-massage, mobility and stretching. */
import type { Figure } from '../types'
import type { BodyFigure, Pose, Pt, Shape } from '../types'
import { move, sketch } from './builders'
import { feet, front, legThrough, reps, variant } from './common'
import { ABC, footTurns, rollerChest, seatedFoot } from './mobility'
import { previous } from './previous'
import { foot, ring, stroke } from './closeUp'

const alphabet: BodyFigure = {
  name: 'Alfabeto con el pie sentado',
  aliases: [],
  view: 'side',
  anchor: 'hip',
  fixed: ['hip', 'shoulder', ...feet],
  poses: [35, 120, 75, 150].map(seatedFoot),
  phases: footTurns(0, 0.6, 'Escribí el abecedario con el pie', 1),
  still: 1,
  gear: ABC,
  zone: { joint: 'nearAnkle' },
  cues: ['Se mueve solo el tobillo.', 'Letras grandes y lentas.', 'Sin dolor.'],
}

const stick: BodyFigure = {
  name: 'Círculos amplios de brazos con un palo',
  aliases: [],
  view: 'front',
  scale: 0.75,
  anchor: 'hip',
  fixed: [...feet],
  poses: [front([146, 148]), front([34, 30])],
  phases: reps(2.5, 0.5, 2.5, ['Subí el palo por arriba', 'Llevalo apenas atrás', 'Bajá despacio']),
  still: 1,
  gear: [{ kind: 'path', points: [{ at: 'farHand', dx: -12 }, { at: 'nearHand', dx: 12 }], width: 4, front: true }],
  zone: { joint: 'nearShoulder' },
  cues: ['Agarre bien ancho.', 'Brazos estirados, sin arquear la espalda.', 'Solo hasta donde no duela.'],
}

const shoulderCars = previous('CARs de hombro')

const wallCircles = variant(shoulderCars, {
  name: 'Círculos de hombro con el brazo apoyado en la pared',
  gear: [{ kind: 'path', points: [[70, 14], [70, 176], [170, 176], [170, 14], [70, 14]], width: 3, tone: 'floor' }, ...shoulderCars.gear],
  cues: ['El brazo se desliza apoyado en la pared.', 'No gires el tronco.', 'Hasta donde no duela.'],
})

/** The foot from the side, with the hand lifting the big toe; the others stay resting. */
function handToe(y: number): Shape[] {
  return [
    stroke('floor', 2, [22, 170], [224, 170]),
    foot(),
    stroke('far', 6, [166, 158], [186, 162], [204, 165]),
    stroke('gear', 10, [166, 158], [188, (158 + y) / 2 - 3], [208, y]),
    // the hand: the index finger below the toe and the thumb above
    stroke('body', 5, [236, y - 30], [220, y + 12], [204, y + 9]),
    stroke('body', 5, [236, y - 30], [206, y - 10]),
  ]
}

const toeLift = sketch('Elevación del dedo gordo con ayuda de la mano', [handToe(162), handToe(122)],
  reps(1.5, 3, 2, ['La mano sube el dedo gordo', 'Sostené', 'Bajá despacio']),
  ['Los otros dedos quedan apoyados.', 'Subí solo hasta sentir tensión, sin dolor.'], 'Primer plano del pie')

const chest = previous('Estiramiento de pectoral en marco + colgarse de la barra')

const ringStretch: BodyFigure = {
  ...chest,
  name: 'Estiramiento de pectoral contra la pared y colgarse de anillas',
  aliases: [],
  gear: [
    { kind: 'wall', x: 156 },
    { kind: 'path', points: [[103, 6], [103, 29]], width: 2 }, { kind: 'path', points: [[137, 6], [137, 29]], width: 2 },
    { kind: 'disc', at: [103, 29], r: 5 }, { kind: 'disc', at: [137, 29], r: 5 },
  ],
  phases: [
    { to: 0, seconds: 4, text: 'En la pared, sostené' },
    { to: 1, seconds: 1.5, text: 'Pasá a las anillas' },
    { to: 1, seconds: 4, text: 'Colgate y sostené' },
    { to: 0, seconds: 1.5, text: 'Volvé a la pared' },
  ],
  cues: ['En la pared: codo a la altura del hombro, avanzá suave.', 'Colgado: aflojá los hombros, sin balanceo.', 'Sin dolor en el hombro.'],
}

/**
 * The sole seen from the front, with both thumbs and a cold towel. `up` = the thumbs from the heel (0) to the toes
 * (1); `cold` = the towel resting on it.
 */
function soleRub(up: number, cold: number): Shape[] {
  const y = 160 - 68 * up
  const hand = (side: 1 | -1): Shape[] => {
    const x = (v: number) => 120 + side * (v + 16 * cold)
    return [
      stroke('body', 9, [x(88), y + 24], [x(46), y + 12], [x(9), y]),
      stroke('body', 5, [x(46), y + 16], [x(52), y - 10], [x(32), y - 20]),
    ]
  }
  const tx = 92 * (1 - cold)
  return [
    stroke('body', 4, [100, 188], [90, 160], [88, 110], [82, 76], [92, 58], [146, 60], [158, 80], [150, 108], [140, 160], [134, 188], [118, 194], [100, 188]),
    ring('body', 4, [93, 36], 13, 'surface'), ring('body', 4, [114, 33], 8, 'surface'), ring('body', 4, [129, 37], 7, 'surface'),
    ring('body', 4, [142, 43], 6.5, 'surface'), ring('body', 4, [153, 52], 6, 'surface'),
    ...hand(-1), ...hand(1),
    stroke('gear', 4, [94 + tx, 92], [146 + tx, 92], [146 + tx, 150], [94 + tx, 150], [94 + tx, 92]),
    stroke('gear', 3, [94 + tx, 104], [146 + tx, 104]),
    ...[0, 60, 120].map((a) => {
      const [dx, dy] = [Math.cos((a * Math.PI) / 180) * 13, Math.sin((a * Math.PI) / 180) * 13]
      return stroke('gear', 3, [120 + tx - dx, 127 - dy], [120 + tx + dx, 127 + dy])
    }),
  ]
}

const soleMassage = sketch('Masaje de planta con los pulgares y toalla fría', [soleRub(0, 0), soleRub(1, 0), soleRub(0.5, 1)], [
  { to: 1, seconds: 2, text: 'Del talón a los dedos' },
  { to: 0, seconds: 2, text: 'Volvé al talón' },
  { to: 1, seconds: 2, text: 'Del talón a los dedos' },
  { to: 2, seconds: 1.5, text: 'Apoyá la toalla fría' },
  { to: 2, seconds: 4, text: 'Dejala unos minutos' },
  { to: 0, seconds: 1.5, text: 'Volvé a empezar' },
], ['Pulgares con presión suave.', 'Cerrá con la toalla fría unos minutos.', 'Sin dolor fuerte.'], 'Primer plano de la planta')

const massage = { anchor: [86, 170] as Pt, leg: [-90, -90] as [number, number], foot: 10 }

const thighMassage = move(
  'Masaje manual con las dos manos en cada zona',
  { ...massage, torso: 18, arm: { to: [112, 162], bend: 1 } },
  { ...massage, torso: 36, arm: { to: [142, 164], bend: 1 } },
  [2, 0.3, 2], ['Deslizá con presión', 'Frená en lo tenso', 'Volvé'],
  [], ['Presión moderada, sin dolor fuerte.', 'Frená en los puntos tensos.', 'No presiones sobre los huesos.'],
  { anchor: 'hip', fixed: ['hip', ...feet], zone: { joint: 'nearHip', toward: 'nearKnee', at: 0.55 } },
)

const calfSit = { anchor: [90, 170] as Pt, leg: { to: [142, 174] as Pt, bend: -1 as const }, farLeg: [-90, -90] as [number, number], farFoot: 10 }

const calfMassage = move(
  'Masaje manual de gemelos con las dos manos',
  { ...calfSit, torso: 22, arm: { to: [134, 160], bend: 1 } },
  { ...calfSit, torso: 8, arm: { to: [120, 142], bend: 1 } },
  [2, 0.3, 2], ['Del tobillo hacia la rodilla', 'Frená en lo tenso', 'Volvé'],
  [], ['Presión moderada, sin dolor fuerte.', 'Frená en los puntos tensos.'],
  { anchor: 'hip', fixed: ['hip', ...feet], zone: { joint: 'nearAnkle', toward: 'nearKnee', at: 0.55 } },
)

const wallBack = (bend: number, hip: number): Pose => ({ anchor: [102, 176], torso: -3, leg: [bend, -bend * 1.3], arm: { rel: [hip, 24], bend: 1 } })

const wallBall = move(
  'Pelota de lacrosse contra la pared en la espalda alta',
  wallBack(14, 16), wallBack(26, 16),
  [2.5, 0.4, 2.5], ['Bajá para que la pelota ruede', 'Frená en lo tenso', 'Subí lento'],
  [{ kind: 'wall', x: 76 }, { kind: 'disc', at: { at: 'shoulder', dx: -9, dy: 8 }, r: 6, width: 4, solid: true }],
  ['La pelota al costado de la columna, nunca encima.', 'Presión moderada.', 'No la pases por la lumbar.'],
  { zone: { joint: 'shoulder' } },
)

/* Pigeon: the front leg bent on the floor and the back one long; the torso lowers. */
const front1 = legThrough([108, 166], [148, 171], [118, 176])

const pigeonPose = (torso: number, hand: number): Pose => ({
  anchor: [108, 166], torso, leg: front1.spec, legShort: front1.short, farLeg: { to: [25, 171], bend: -1 }, farLegShort: [1, 1], foot: 100, farFoot: 260,
  arm: { to: [hand, 176], bend: 1 },
})

const pigeon: BodyFigure = {
  name: 'Pigeon Pose / movilidad cadera',
  aliases: ['Pigeon Pose / movilidad cadera en el piso'],
  view: 'side',
  anchor: 'hip',
  fixed: ['hip'],
  poses: [pigeonPose(40, 148), pigeonPose(68, 188)],
  phases: reps(4, 8, 3, ['Bajá el pecho de a poco', 'Respirá y sostené', 'Volvé despacio']),
  still: 1,
  gear: [],
  zone: { joint: 'hip' },
  cues: ['La cadera derecha, sin volcarte.', 'Bajá solo hasta una tensión cómoda.', 'Si molesta la rodilla, acercá el pie a la cadera.'],
}

const childPose = (curve: number): Pose => ({ anchor: [130, 174], torso: 99, neck: 106, curve, leg: [92, -58], foot: -90, arm: { to: [188, 176], bend: 1 } })

const childBreath = move(
  'Respiración diafragmática en posición del niño',
  childPose(0), childPose(-8),
  [4, 1, 5], ['Inhalá: la espalda se ensancha', 'Pausa', 'Exhalá largo'],
  [], ['Cadera hacia los talones.', 'Inhalá por la nariz hacia la espalda baja.', 'Si molesta la rodilla, separalas un poco.'],
  { anchor: 'nearKnee', fixed: ['nearKnee', 'farKnee', ...feet, 'nearHand'] },
)

const towelSpine = sketch('Toalla enrollada a lo largo de la columna, acostado', [rollerChest(0.75, 5), rollerChest(1, 5)],
  reps(4, 2, 5, ['Inhalá y dejá caer los hombros', 'Sostené', 'Exhalá largo']),
  ['Cabeza y cadera apoyadas sobre la toalla.', 'Brazos flojos a los costados.', 'Si tira el hombro, bajá los brazos.'])

export const STRETCHING: Figure[] = [
  alphabet, stick, wallCircles, toeLift, ringStretch, soleMassage, thighMassage, calfMassage, wallBall, pigeon, childBreath, towelSpine,
]
