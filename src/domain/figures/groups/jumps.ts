/* Saltos, lanzamientos y pasos rápidos. */
import type { Figure } from '../types'
import type { BodyFigure, Pose, Pt } from '../types'
import { base } from './builders'
import { feet, lower, reps, variant } from './common'
import { previous } from './previous'

const thrower = previous('Lanzamiento rotacional de balón medicinal contra pared')

const lowLoad: Pose = { ...(thrower.poses[0] as Pose), anchor: [114, 104], torso: -18, arm: { to: [99, 112], bend: -1 }, farArm: { to: [92, 114], bend: 1 } }

const highRelease: Pose = { ...(thrower.poses[1] as Pose), anchor: [124, 93], torso: 6, arm: { to: [164, 44], bend: -1 }, farArm: { to: [156, 46], bend: 1 } }

const diagonalThrow = variant(thrower, {
  name: 'Lanzamiento de balón medicinal en diagonal hacia arriba, con el pie de atrás pivotando',
  scale: 1,
  poses: [lowLoad, highRelease, { ...highRelease, ball: [214, 24] }],
  cues: ['Desde abajo hacia arriba, girando desde la cadera.', 'El pie de atrás pivota: nunca clavado.', 'Abdomen firme.'],
})

const overheadCocked: Pose = { anchor: [84, 176], torso: -7, neck: 4, leg: [8, -14], arm: [6, -62] }

const overheadRelease: Pose = { anchor: [84, 176], torso: 14, neck: 8, leg: [14, -22], arm: [46, 54] }

const overheadThrow: BodyFigure = {
  name: 'Lanzamiento de balón medicinal por arriba de la cabeza contra la pared',
  aliases: [],
  view: 'side',
  scale: 0.82,
  anchor: 'nearAnkle',
  fixed: [...feet],
  poses: [overheadCocked, overheadRelease, { ...overheadRelease, ball: [213, 40] }],
  phases: [
    { to: 1, seconds: 0.35, text: 'Tirá por arriba de la cabeza' },
    { to: 2, seconds: 0.45, text: 'Tirá por arriba de la cabeza' },
    { to: 0, seconds: 1, text: 'Recibí y llevala atrás' },
    { to: 0, seconds: 0.6, text: 'Abdomen firme' },
  ],
  still: 0,
  gear: [{ kind: 'wall', x: 228 }, { kind: 'ball', radius: 10 }],
  zone: lower,
  cues: ['Abdomen apretado: no arquees la espalda al llevarla atrás.', 'Pies firmes, sin saltar.', 'Cada tiro a máxima velocidad.'],
}

/** De frente: cadera y los dos tobillos. */
const skate = (x: number, y: number, near: Pt, far: Pt, torso = 0): Pose => ({
  anchor: [x, y], torso, leg: { to: near, bend: -1 }, farLeg: { to: far, bend: 1 }, foot: 100, farFoot: 260, arm: [150, 190], farArm: [210, 170],
})

const onRight = skate(154, 100, [160, 176], [124, 142], 6)

const flying = skate(120, 84, [148, 156], [98, 140])

const onLeft = skate(86, 100, [116, 142], [80, 176], -6)

const lateralBound: BodyFigure = {
  name: 'Lateral Bound con pausa',
  aliases: ['Lateral Bound con pausa (salto lateral)'],
  view: 'front',
  anchor: 'hip',
  fixed: [],
  poses: [onRight, flying, onLeft],
  phases: [
    { to: 1, seconds: 0.3, text: 'Saltá al costado' },
    { to: 2, seconds: 0.3, text: 'Caé en un pie' },
    { to: 2, seconds: 2, text: 'Quieto 2 segundos' },
    { to: 1, seconds: 0.3, text: 'Saltá al otro lado' },
    { to: 0, seconds: 0.3, text: 'Caé en un pie' },
    { to: 0, seconds: 2, text: 'Quieto 2 segundos' },
  ],
  still: 2,
  gear: [],
  zone: { joint: 'farKnee' },
  cues: ['Caé suave sobre un pie y quedate quieto.', 'La rodilla no se va hacia adentro.', 'Saltá solo lo que puedas frenar.'],
}

const slamHigh: Pose = {
  anchor: [112, 94], torso: -10, leg: { to: [142, 174], bend: -1 }, farLeg: { to: [96, 174], bend: 1 },
  foot: 100, farFoot: 260, arm: { to: [89, 45], bend: -1 }, farArm: { to: [85, 43], bend: 1 },
}

const slamLow: Pose = {
  anchor: [123, 108], torso: 34, leg: { to: [142, 174], bend: -1 }, farLeg: { to: [106, 163], bend: 1 },
  foot: 100, farFoot: 165, arm: { to: [162, 120], bend: -1 }, farArm: { to: [158, 118], bend: 1 },
}

const sideSlam: BodyFigure = {
  name: 'Slam rotacional de balón al piso, con el pie de atrás pivotando',
  aliases: [],
  view: 'front',
  anchor: 'hip',
  fixed: ['nearAnkle'],
  poses: [slamHigh, slamLow, { ...slamLow, ball: [184, 168] }],
  phases: [
    { to: 1, seconds: 0.45, text: 'Girá y golpeá abajo' },
    { to: 2, seconds: 0.2, text: 'Girá y golpeá abajo' },
    { to: 2, seconds: 0.4, text: 'El pie de atrás pivota' },
    { to: 0, seconds: 1.1, text: 'Juntala y volvé arriba' },
    { to: 0, seconds: 0.5, text: 'Juntala y volvé arriba' },
  ],
  still: 1,
  gear: [{ kind: 'ball', radius: 10 }],
  zone: { joint: 'farKnee' },
  cues: ['Girá desde la cadera; los brazos acompañan.', 'El pie de atrás pivota: nunca clavado.', 'Para juntarla, doblá cadera y rodillas.'],
}

const jumpStand: Pose = { anchor: [112, 176], torso: 3, leg: [2, -3], arm: [178, 172] }

const jumpLoad: Pose = { anchor: [112, 176], torso: 36, leg: [32, -70], arm: [228, 222] }

const jumpAir: Pose = { anchor: [112, 146], torso: 4, leg: [6, -10], foot: 145, arm: [28, 14] }

const squatJump: BodyFigure = {
  name: 'Squat Jump (sin peso)',
  aliases: [],
  view: 'side',
  scale: 0.75,
  anchor: 'nearAnkle',
  fixed: [],
  poses: [jumpStand, jumpLoad, jumpAir],
  phases: [
    { to: 1, seconds: 0.7, text: 'Cargá la cadera' },
    { to: 2, seconds: 0.4, text: 'Saltá' },
    { to: 1, seconds: 0.45, text: 'Aterrizá suave' },
    { to: 1, seconds: 0.5, text: 'Frená con las rodillas y la cadera' },
    { to: 0, seconds: 0.8, text: 'Parate' },
    { to: 0, seconds: 0.5, text: 'Parate' },
  ],
  still: 2,
  gear: [],
  zone: { joint: 'nearKnee' },
  cues: ['Aterrizá suave, flexionando cadera y rodillas.', 'Las rodillas no se meten hacia adentro.', 'La calidad vale más que la altura.'],
}

const boxJump = base('Box Jump al cajón')

const stepBoxJump: BodyFigure = {
  ...boxJump,
  name: 'Step Box Jump',
  aliases: [],
  poses: [
    { anchor: [40, 176], torso: 5, leg: [3, -5], farLeg: [3, -5], arm: [178, 172] },
    { anchor: [70, 176], torso: 30, leg: [24, -56], farLeg: [52, -6], arm: [228, 222] },
    { anchor: [164, 142], torso: 35, leg: [32, -72], farLeg: [32, -72], arm: [120, 95] },
    { anchor: [164, 142], torso: 3, leg: [2, -3], farLeg: [2, -3], arm: [178, 172] },
    { anchor: [156, 142], torso: 12, leg: [38, -91], farLeg: [31, 11], arm: [172, 165] },
    { anchor: [120, 176], torso: 4, leg: [3, -5], farLeg: [3, -5], arm: [178, 172] },
  ],
  phases: [
    { to: 1, seconds: 0.6, text: 'Un paso y cargá' },
    { to: 2, seconds: 0.55, text: 'Saltá al cajón', lift: 20 },
    { to: 2, seconds: 0.8, text: 'Aterrizá suave' },
    { to: 3, seconds: 0.8, text: 'Parate arriba' },
    { to: 4, seconds: 1, text: 'Bajá de a un pie' },
    { to: 5, seconds: 0.8, text: 'Nunca saltando' },
    { to: 0, seconds: 1, text: 'Volvé a tu lugar' },
  ],
  gear: [{ kind: 'box', x: 140, y: 146, width: 62 }],
  cues: ['Aterrizá suave arriba del cajón con los dos pies.', 'Bajá caminando, nunca saltando.', 'Cajón bajo: importa la calidad.'],
}

const stepUp = previous('Step-up al cajón con mancuernas (rodilla a 90°)')

const fastStep = variant(stepUp, {
  name: 'Step-Up explosivo (sin salto)',
  phases: reps(0.6, 0.5, 2, ['Subí rápido', 'Cadera estirada', 'Bajá controlado']),
  gear: [stepUp.gear[0]],
  cues: ['Subí rápido y bajá lento.', 'Sin saltar: un pie siempre apoyado.', 'La rodilla sigue la punta del pie.'],
})

export const JUMPS: Figure[] = [
  diagonalThrow, overheadThrow, lateralBound, sideSlam, squatJump, stepBoxJump, fastStep,
]
