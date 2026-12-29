/* Tanda 4: movilidad, liberación y respiración. */
import type { BodyFigure, Figure, Gear, Phase, Pose, Pt, Shape, SketchFigure } from '../types'
import { anchoredBand, feet, legThrough, lower, reps, variant } from './comun'
import { arrow, FROM_ABOVE, PRIMEROS_PLANOS, ring, stroke, under, type Roller } from './primerplano'
import { side, SIDE_STAND } from './rodilla'

const line = (...points: Pt[]): Gear => ({ kind: 'path', points, width: 3 })
const rollArrow = (x: number, y: number): Gear[] => [
  line([x - 20, y], [x + 20, y]), line([x - 13, y - 6], [x - 20, y], [x - 13, y + 6]), line([x + 13, y - 6], [x + 20, y], [x + 13, y + 6]),
]

/* ── rodillo y pelota ── */

const roller = (at: Pt, r: number): Gear => ({ kind: 'disc', at, r, width: 5 })
const spikes = (at: Pt): Gear => ({ kind: 'disc', at, r: 3, solid: true })
const ball = (at: Pt, r: number): Gear => ({ kind: 'disc', at, r, width: 4, solid: true })

function release(name: string, poses: Pose[], gear: Gear[], cues: string[], extra: Partial<BodyFigure> = {}): BodyFigure {
  return {
    name,
    aliases: [],
    view: 'side',
    anchor: 'hip',
    fixed: [],
    poses,
    phases: reps(2.5, 0.4, 2.5, ['Rodá lento', 'Frená en lo tenso', 'Volvé lento']),
    still: 0,
    gear,
    zone: { joint: 'nearHip', toward: 'nearKnee', at: 0.5 },
    cues,
    ...extra,
  }
}

const prone = (x: number): Pose => ({ anchor: [x, 150], torso: -90, leg: [-90, -90], foot: 130, arm: [180, 90] })
const PRONE = [prone(116), prone(138)]
const quadCues = ['Lento: frená en los puntos tensos.', 'Abdomen firme, sin hundir la cintura.', 'Nunca sobre la rodilla.']
const quadRoll = release('Foam roller cuádriceps, aductores, gemelos', PRONE, [roller([150, 166], 11), spikes([150, 166]), ...rollArrow(150, 122)], quadCues)

const sitting = (x: number, y: number): Pose => ({ anchor: [x, y], torso: -38, leg: [-90, -90], foot: 30, arm: { to: [60, 174], bend: -1 } })
const SEATED = [sitting(84, 157), sitting(98, 157)]
const calfZone = { joint: 'nearAnkle', toward: 'nearKnee', at: 0.5 } as const
const calfRoll = release('Foam roller gemelos y sóleo', SEATED, [roller([150, 170], 9), spikes([150, 170]), ...rollArrow(150, 126)], ['Rodilla estirada para el gemelo, flexionada para el sóleo.', 'Lento, frená en los puntos tensos.'], { zone: calfZone })
const hamRoll = release('Foam roller isquios, glúteos, gemelos', SEATED, [roller([112, 170], 9), spikes([112, 170]), ...rollArrow(116, 126)], ['Lento, frená en los puntos tensos.', 'Nunca sobre la rodilla.'])

const onBack = (x: number): Pose => ({ anchor: [x, 163], torso: -80, neck: -74, leg: { to: [158, 175], bend: -1 }, arm: { rel: [-19, -4], bend: -1 } })
const backRoll = release('Foam roller dorsal + espalda alta', [onBack(112), onBack(128)], [roller([76, 168], 9), spikes([76, 168]), ...rollArrow(80, 112)], ['Rodá solo la espalda alta, no la lumbar.', 'Sostené la cabeza con las manos.', 'Cadera apenas despegada del piso.'], { fixed: [...feet], zone: { joint: 'shoulder' } })

const releases: BodyFigure[] = [
  quadRoll,
  variant(quadRoll, {
    name: 'Foam roller cuádriceps, banda IT, aductores',
    cues: ['Lento: frená en los puntos tensos.', 'El dibujo muestra cuádriceps. Para la banda IT, ponete de costado.'],
  }),
  calfRoll, hamRoll, backRoll,
  variant(quadRoll, {
    name: 'Pelota de lacrosse en cuádriceps, aductores y gemelos',
    gear: [ball([150, 168], 8), ...rollArrow(150, 122)],
    cues: ['Lento: frená en los puntos tensos.', 'Nunca sobre la rodilla.'],
  }),
  variant(quadRoll, {
    name: 'Pelota de lacrosse en cuádriceps, banda iliotibial y aductores',
    gear: [ball([150, 168], 8), ...rollArrow(150, 122)],
    cues: ['Lento: frená en los puntos tensos.', 'El dibujo muestra cuádriceps. Para la banda iliotibial, ponete de costado.'],
  }),
  variant(calfRoll, {
    name: 'Pelota de lacrosse en gemelos y sóleo, sentado',
    gear: [ball([150, 171], 7), ...rollArrow(150, 126)],
    cues: ['Presión moderada, sin dolor fuerte.', 'Frená en los puntos tensos.'],
  }),
  variant(hamRoll, {
    name: 'Pelota de lacrosse en isquios, glúteos y gemelos',
    gear: [ball([112, 171], 7), ...rollArrow(116, 126)],
    cues: ['Presión moderada, sin dolor fuerte.', 'Nunca sobre la rodilla.'],
  }),
]

/* ── CARs de cadera y hombro ── */

const carStand = { anchor: [104, 176] as Pt, torso: 1, farLeg: [1, -2] as [number, number], arm: [185, 170] as [number, number], farArm: { to: [149, 72] as Pt, bend: 1 as const } }
const carPose = (leg: [number, number], short: number, foot: number): Pose => ({ ...carStand, leg, legShort: [1, short], foot, farLegShort: [1, 1], farFoot: 90 })

function hipCars(name: string, ankle: boolean, cues: string[], aliases: string[] = []): BodyFigure {
  const feetAngles = ankle ? [60, 130, 70] : [90, 100, 110]
  return {
    name,
    aliases,
    view: 'side',
    anchor: 'farAnkle',
    fixed: ['farAnkle'],
    poses: [carPose([0, -92], 1, feetAngles[0]), carPose([20, -84], 0.3, feetAngles[1]), carPose([76, 26], 1, feetAngles[2])],
    phases: [
      { to: 1, seconds: 2, text: 'Rodilla arriba y hacia afuera', linear: true },
      { to: 2, seconds: 2, text: 'Llevala atrás, rotando', linear: true },
      { to: 0, seconds: 2.5, text: 'Volvé adelante', linear: true },
    ],
    still: 0,
    gear: [
      { kind: 'wall', x: 154 },
      { kind: 'path', points: [[150, 128], [142, 142], [120, 152], [98, 152], [78, 142], [70, 128]], width: 2, tone: 'care', dash: '4 4' },
      line([80, 135], [70, 128], [68, 140]),
    ],
    zone: { joint: 'hip' },
    cues,
  }
}

const shoulderCircle = (angle: number): Pose => ({ anchor: [116, 176], torso: 0, leg: [1, -2], arm: [angle, angle], farArm: [180, 176] })
const shoulderCars: BodyFigure = {
  name: 'CARs de hombro',
  aliases: [],
  view: 'side',
  scale: 0.75,
  anchor: 'nearAnkle',
  fixed: [...feet],
  poses: [180, 90, 0, -90, -180].map(shoulderCircle),
  phases: [
    { to: 1, seconds: 1.5, text: 'Subí por adelante', linear: true },
    { to: 2, seconds: 1.5, text: 'Bien arriba', linear: true },
    { to: 3, seconds: 1.5, text: 'Seguí por atrás', linear: true },
    { to: 4, seconds: 1.5, text: 'Completá el círculo', linear: true },
    { to: 0, seconds: 0, text: 'Completá el círculo' },
  ],
  still: 1,
  gear: [{ kind: 'disc', at: 'shoulder', r: 41, width: 2, tone: 'care', dash: '4 5' }],
  zone: { joint: 'shoulder' },
  cues: ['El círculo más grande que puedas, lento.', 'No arquees la espalda ni gires el tronco.', 'Sin dolor.'],
}

/* ── tobillo contra la pared ── */

const kneeToWall = (shin: number, thigh: number): Pose => ({ anchor: [156, 176], torso: 0, leg: [shin, thigh], farLeg: { to: [82, 172], bend: -1 }, arm: { to: [169, 101], bend: 1 } })
const dorsiflexion: BodyFigure = {
  name: 'Dorsiflexión rodilla a la pared',
  aliases: [],
  view: 'side',
  anchor: 'nearAnkle',
  fixed: ['nearAnkle', 'nearHand'],
  poses: [kneeToWall(8, -86), kneeToWall(31, -82)],
  phases: reps(2, 2, 1, ['Rodilla hacia la pared', 'Talón pegado al piso', 'Volvé']),
  still: 1,
  gear: [{ kind: 'wall', x: 183 }],
  zone: { joint: 'nearAnkle' },
  cues: ['El talón no se despega del piso.', 'La rodilla va derecho, sin irse hacia adentro.', 'Medí la distancia del pie a la pared y anotala.'],
}

const bandDorsiflexion = variant(dorsiflexion, {
  name: 'Dorsiflexión de tobillo con banda tirando hacia atrás',
  gear: [...dorsiflexion.gear, ...anchoredBand([40, 170], { at: 'nearAnkle', dx: -2 }, 34)],
  cues: ['La banda tira del tobillo hacia atrás.', 'El talón no se despega del piso.'],
})

/* ── respiración ── */

const breathe = (seconds: [number, number]) => [
  { to: 1, seconds: seconds[0], text: 'Inhalá por la nariz: sube la panza' },
  { to: 1, seconds: 1, text: 'Pausa' },
  { to: 0, seconds: seconds[1], text: 'Exhalá largo' },
  { to: 0, seconds: 1, text: 'Pausa' },
]

const lying = { anchor: [112, 169] as Pt, torso: -90, neck: -90 }
const belly = (legs: Partial<Pose> & Pick<Pose, 'leg'>): Pose[] => [
  { ...lying, curve: 0, arm: { to: [93, 163], bend: -1 }, ...legs },
  { ...lying, curve: 8, arm: { to: [93, 155], bend: -1 }, ...legs },
]
const breathArrow: Gear[] = [line([98, 118], [98, 92]), line([92, 100], [98, 92], [104, 100])]

function breathing(name: string, poses: Pose[], gear: Gear[], cues: string[], aliases: string[] = []): BodyFigure {
  return {
    name,
    aliases,
    view: 'side',
    anchor: 'hip',
    fixed: ['hip', 'shoulder'],
    poses,
    phases: breathe([4, 5]),
    still: 1,
    gear: [...gear, ...breathArrow],
    zone: lower,
    cues,
  }
}

const breathCues = ['Inhalá por la nariz inflando la panza.', 'Exhalá largo, costillas abajo.', 'Lumbar apoyada en el piso.']
const onBench = belly({ leg: [-90, 180] })
const breath9090 = breathing('Respiración diafragmática 90/90', onBench, [{ kind: 'bench', from: [126, 132], to: [174, 132] }], breathCues, ['Respiración diafragmática'])
const chairBreath = variant(breath9090, {
  name: 'Respiración diafragmática acostado con las piernas sobre una silla',
  gear: [line([126, 131], [172, 131], [172, 80]), line([130, 131], [130, 178]), line([172, 131], [172, 178]), ...breathArrow],
  cues: breathCues.slice(0, 2),
})

/* con algo bajo la planta: rodillas flexionadas y un pie apoyado encima */
const footUp = belly({ leg: { to: [156, 162], bend: -1 }, farLeg: { to: [144, 175], bend: -1 } })
const underFoot = (kind: Roller): Gear[] =>
  under(kind, [164, 171], 7).map((shape): Gear =>
    shape.type === 'line'
      ? { kind: 'path', points: shape.points, width: shape.width }
      : { kind: 'disc', at: shape.center, r: shape.r, width: shape.width, solid: shape.fill === 'tone' })

const footCues = ['Inhalá por la nariz inflando la panza.', 'Exhalá largo y aflojá el pie.', 'Presión suave bajo la planta.']
const footBreath = (name: string, kind: Roller, cues: string[], aliases: string[] = []) => breathing(name, footUp, underFoot(kind), cues, aliases)

const breaths: BodyFigure[] = [
  breath9090, chairBreath,
  footBreath('Respiración + botella congelada en planta', 'bottle', footCues, ['Respiración diafragmática con botella congelada bajo la planta']),
  footBreath('Respiración diafragmática + pelota en planta', 'ball', [...footCues.slice(0, 2), 'Opcional: algo frío al terminar.']),
  footBreath('Respiración diafragmática con toalla fría bajo la planta', 'towel', footCues.slice(0, 2)),
  footBreath('Respiración diafragmática con pelota rodando suave bajo la planta', 'ball', footCues),
  footBreath('Respiración diafragmática con pelota de tenis bajo la planta', 'tennis', footCues),
]

/* ── flexor de cadera y medio split ── */

function couchPose(hip: Pt, farAnkle: Pt, farKnee: Pt): Pose {
  const far = legThrough(hip, farKnee, farAnkle)
  return { anchor: hip, torso: -2, leg: { to: [150, 176], bend: -1 }, farLeg: far.spec, farLegShort: far.short, farFoot: -40, arm: { to: [hip[0] + 24, hip[1] - 3], bend: 1 } }
}
const couch: BodyFigure = {
  name: 'Couch stretch (flexor de cadera)',
  aliases: ['Couch stretch'],
  view: 'side',
  anchor: 'hip',
  fixed: ['nearAnkle'],
  poses: [couchPose([106, 141], [75, 134], [84, 174]), couchPose([113, 145], [75, 134], [84, 174])],
  phases: reps(3, 5, 2, ['Cadera adelante', 'Sostené 45 segundos', 'Aflojá']),
  still: 1,
  gear: [{ kind: 'wall', x: 66 }],
  zone: { joint: 'farHip' },
  cues: ['Glúteo apretado y pelvis hacia adentro.', 'No arquees la espalda baja.', 'Rodilla de atrás sobre algo blando.'],
}
const lowLunge = variant(couch, {
  name: 'Estocada baja con rodilla apoyada sobre un almohadón y glúteo apretado',
  poses: [couchPose([106, 141], [43, 174], [84, 171]), couchPose([113, 145], [43, 174], [84, 171])],
  gear: [line([70, 178], [98, 178])],
  cues: ['Glúteo apretado y pelvis hacia adentro.', 'No arquees la espalda baja.'],
})

const split = (torso: number, leg: number, arm: [number, number]): Pose => ({
  anchor: [92, 174], torso, leg: [leg, leg], foot: 12, farLeg: [90, 0], farFoot: -90, arm,
})
const halfSplit: BodyFigure = {
  name: 'Half Split con PAILs/RAILs',
  aliases: ['Half Split'],
  view: 'side',
  anchor: 'farKnee',
  fixed: ['farKnee', 'farAnkle'],
  poses: [split(28, -57, [160, 140]), split(68, -57, [176, 168]), split(68, -63, [176, 168])],
  phases: [
    { to: 1, seconds: 3, text: 'Doblá desde la cadera' },
    { to: 1, seconds: 10, text: 'Empujá el talón contra el piso' },
    { to: 2, seconds: 1, text: 'Ahora levantá el talón' },
    { to: 2, seconds: 10, text: 'Sostené 10 segundos en el aire' },
    { to: 0, seconds: 2, text: 'Volvé despacio' },
  ],
  still: 1,
  gear: [],
  zone: { joint: 'nearHip', toward: 'nearKnee', at: 0.55 },
  cues: ['Espalda larga: doblá desde la cadera.', 'Empujá el talón contra el piso 10 segundos.', 'Después levantalo 10 segundos sin manos.'],
}

/* ── pecho en el marco y colgarse ── */

const onFrame: Pose = { anchor: [120, 72], torso: 0, leg: [-3, -3], farLeg: [3, 3], foot: 100, farFoot: 260, arm: [92, 0], farArm: [268, 360] }
const hanging: Pose = { anchor: [120, 71], torso: 0, leg: [-3, -3], farLeg: [3, 3], legShort: [0.55, 1], foot: 160, farFoot: 200, arm: [16, 4], farArm: [344, 356] }
const chest: BodyFigure = {
  name: 'Estiramiento de pectoral en marco + colgarse de la barra',
  aliases: ['Estiramiento de pectoral en marco'],
  view: 'front',
  scale: 0.8,
  anchor: 'shoulder',
  fixed: [],
  poses: [onFrame, hanging],
  phases: [
    { to: 0, seconds: 4, text: 'En el marco, 45 segundos' },
    { to: 1, seconds: 1.5, text: 'Pasá a la barra' },
    { to: 1, seconds: 4, text: 'Colgate 45 segundos' },
    { to: 0, seconds: 1.5, text: 'Volvé al marco' },
  ],
  still: 0,
  gear: [{ kind: 'pullbar', at: [120, 29], width: 70 }],
  zone: { joint: 'nearShoulder' },
  cues: ['En el marco: codos a la altura del hombro, avanzá suave.', 'Colgado: aflojá los hombros, sin balanceo.', 'Sin dolor en el hombro.'],
}

/* ── Cossack con TRX ── */

const reach = { arm: [148, 300] as [number, number], farArm: [212, 60] as [number, number], armShort: [0.7, 0.7] as [number, number] }
const cossackStand: Pose = { ...SIDE_STAND, ...reach, farFoot: 260 }
const straps: Gear[] = [
  { kind: 'path', points: [[122, 6], 'nearHand'], width: 2 },
  { kind: 'path', points: [[122, 6], 'farHand'], width: 2 },
  { kind: 'disc', at: [122, 6], r: 4, solid: true },
]
const cossack: BodyFigure = {
  name: 'Cossack Squat asistido (TRX)',
  aliases: ['Cossack Squat'],
  view: 'front',
  anchor: 'nearAnkle',
  fixed: ['nearAnkle'],
  poses: [cossackStand, side(150, 132, [184, 150], [109, 153], { ...reach, farFoot: 325 })],
  phases: reps(3, 0.6, 1.5, ['Bajá hacia un lado', 'La otra punta mira arriba', 'Volvé ayudándote']),
  still: 1,
  gear: straps,
  zone: { joint: 'nearKnee' },
  cues: ['Bajá solo hasta donde la rodilla siga alineada con el pie.', 'Talón apoyado en la pierna que dobla.', 'Sostenete del TRX.'],
}
const columnCossack = variant(cossack, {
  name: 'Sentadilla lateral asistida agarrado de una columna',
  gear: [{ kind: 'path', points: [[122, 8], [122, 176]], width: 9, tone: 'floor' }],
  cues: ['Agarrate de la columna con las dos manos.', 'La rodilla sigue la punta del pie.'],
})

/* ── dos ejercicios en un mismo bucle: primero la cadera, después el tobillo ── */

/** Sentado en el piso con una pierna estirada, apoyado en las manos: el pie dibuja en el aire. */
export const seatedFoot = (foot: number): Pose => ({
  anchor: [92, 170], torso: -20, neck: -8, leg: [-98, -98], foot, farLeg: [30, -135], farFoot: 90, arm: [198, 198],
})

/** En cuatro apoyos, moviendo la pierna de acá. */
const onAllFours = (leg: [number, number], thigh = 1): Pose => ({
  anchor: [92, 132], torso: 77, neck: 82, leg, legShort: [1, thigh], foot: -90, farLeg: [90, 0], farLegShort: [1, 1], farFoot: -90, arm: [180, 180],
})
const fourPoses = [onAllFours([90, 0]), onAllFours([72, -50]), onAllFours([82, 8], 0.35), onAllFours([130, 80])]
const fourCircle = (seconds: number): BodyFigure['phases'] => [
  { to: 1, seconds, text: 'Rodilla al pecho', linear: true },
  { to: 2, seconds, text: 'Abrila al costado', linear: true },
  { to: 3, seconds, text: 'Llevala atrás', linear: true },
  { to: 0, seconds, text: 'Bajala y repetí', linear: true },
]

const quadCars: BodyFigure = {
  name: 'CARs de cadera en cuadrupedia',
  aliases: [],
  view: 'side',
  anchor: 'hip',
  fixed: ['hip', 'shoulder', 'nearHand', 'farHand'],
  poses: fourPoses,
  phases: fourCircle(1.6),
  still: 2,
  gear: [],
  zone: { joint: 'hip' },
  cues: ['Círculo lo más grande posible y lento.', 'La pelvis no rota ni se hunde.', 'Hacé los dos sentidos.'],
}
/** Cuatro posiciones del pie, desde el índice `first`. */
export const footTurns = (first: number, seconds: number, text: string, times: number): BodyFigure['phases'] =>
  Array.from({ length: 4 * times }, (_, i) => ({ to: first + ((i + 1) % 4), seconds, text, linear: true }))

const quadAndAnkle: BodyFigure = {
  name: 'CARs de cadera en cuadrupedia y círculos de tobillo sentado',
  aliases: [],
  view: 'side',
  anchor: 'hip',
  fixed: [],
  poses: [...fourPoses, ...[40, 90, 140, 90].map(seatedFoot)],
  phases: [
    ...fourCircle(1.4),
    { to: 4, seconds: 0, text: 'Ahora sentado' },
    ...footTurns(4, 0.6, 'Ahora sentado: círculos de tobillo', 2),
    { to: 0, seconds: 0, text: 'Volvé a cuatro apoyos' },
  ],
  still: 2,
  gear: [],
  zone: { joint: 'hip' },
  cues: ['Primero la cadera: círculos grandes sin mover la pelvis.', 'Después sentado: solo se mueve el tobillo.', 'Lento y en los dos sentidos.'],
}

/** Acostado de costado: la pierna de arriba dibuja un círculo grande. */
const onSide = (shin: number, thigh: number): Pose => ({
  anchor: [104, 160], torso: -90, leg: [shin, thigh], foot: shin + 160, farLeg: [-80, -80], farFoot: 100,
  arm: [108, 108], farArm: [270, 270],
})
const sidePoses = [onSide(263, 263), onSide(292, 122), onSide(282, 205)]

export const ABC: Gear[] = [
  line([168, 112], [174, 96], [180, 112]), line([171, 106], [177, 106]),
  line([187, 112], [187, 96], [193, 98], [193, 102], [187, 104], [194, 106], [194, 110], [187, 112]),
  line([212, 98], [206, 96], [201, 101], [201, 108], [206, 112], [212, 110]),
]

const sideAndAlphabet: BodyFigure = {
  name: 'CARs de cadera acostado de lado y alfabeto con el pie',
  aliases: [],
  view: 'side',
  anchor: 'hip',
  fixed: [],
  poses: [...sidePoses, ...[35, 120, 75, 150].map(seatedFoot)],
  phases: [
    { to: 1, seconds: 1.6, text: 'Rodilla hacia el pecho', linear: true },
    { to: 2, seconds: 1.6, text: 'Subila al techo', linear: true },
    { to: 0, seconds: 1.8, text: 'Llevala atrás y bajá', linear: true },
    { to: 3, seconds: 0, text: 'Ahora sentado' },
    ...footTurns(3, 0.5, 'Ahora escribí el abecedario con el pie', 3),
    { to: 0, seconds: 0, text: 'Volvé a acostarte' },
  ],
  still: 2,
  gear: ABC,
  zone: { joint: 'hip' },
  cues: ['Acostado: círculo grande sin rodar la pelvis.', 'Sentado: el abecedario moviendo solo el tobillo.', 'Lento y sin dolor.'],
}

/* ── flexor de cadera de pie, con el pie de atrás en un banco ── */

const rearUp = { farLeg: { to: [72, 140] as Pt, bend: -1 as const }, farFoot: -95, arm: { rel: [3, 40] as Pt, bend: 1 as const } }
const standingFlexor: BodyFigure = {
  name: 'Estiramiento de flexor de cadera de pie con el pie atrás sobre un banco',
  aliases: [],
  view: 'side',
  anchor: 'nearAnkle',
  fixed: ['nearAnkle', 'farAnkle'],
  poses: [
    { anchor: [140, 176], torso: 3, leg: [8, -26], ...rearUp },
    { anchor: [140, 176], torso: -5, leg: [24, -46], ...rearUp },
  ],
  phases: reps(3, 5, 2, ['Meté la pelvis y bajá', 'Sostené 45 segundos', 'Aflojá']),
  still: 1,
  gear: [{ kind: 'bench', from: [40, 146], to: [82, 146] }],
  zone: { joint: 'farHip' },
  cues: ['Glúteo de atrás apretado y pelvis hacia adentro.', 'No arquees la espalda baja.', 'Tené algo cerca para agarrarte.'],
}

/* ── isquios: sentado en un banco y acostado con banda ── */

const seated = (torso: number, arm: [number, number]): Pose => ({
  anchor: [86, 128], torso, leg: [-90, -90], foot: 5, farLeg: { to: [98, 176], bend: -1 }, farFoot: 90, arm,
})
const benchSplit: BodyFigure = {
  name: 'Half split sentado con la pierna estirada sobre un banco',
  aliases: [],
  view: 'side',
  anchor: 'hip',
  fixed: ['hip', 'nearAnkle', 'farAnkle'],
  poses: [seated(6, [155, 110]), seated(50, [128, 112])],
  phases: reps(3, 6, 2, ['Pecho hacia el pie', 'Respirá y sostené', 'Volvé despacio']),
  still: 1,
  gear: [{ kind: 'bench', from: [64, 134], to: [186, 134] }],
  zone: { joint: 'nearHip', toward: 'nearKnee', at: 0.55 },
  cues: ['Pierna estirada y punta del pie hacia vos.', 'Doblá desde la cadera, espalda larga.', 'Sin rebotes.'],
}

const strapped = (leg: number, arm: number): Pose => ({
  anchor: [116, 171], torso: -90, neck: -88, leg: [leg, leg], foot: leg + 100, farLeg: [-90, -90], farFoot: -4, arm: [92, arm],
})
const strapHamstring: BodyFigure = {
  name: 'Estiramiento de isquios acostado con banda, con PAILs/RAILs',
  aliases: [],
  view: 'side',
  anchor: 'hip',
  fixed: ['hip', 'shoulder', 'farAnkle'],
  poses: [strapped(-140, 45), strapped(-152, 40), strapped(-160, 38)],
  phases: [
    { to: 1, seconds: 3, text: 'Subí la pierna con la banda' },
    { to: 1, seconds: 10, text: 'Empujá contra la banda 10 segundos' },
    { to: 2, seconds: 1, text: 'Ahora traé la pierna sin la banda' },
    { to: 2, seconds: 10, text: 'Sostené 10 segundos' },
    { to: 0, seconds: 2, text: 'Aflojá' },
  ],
  still: 1,
  gear: [{ kind: 'path', points: ['nearHand', { at: 'nearAnkle', dx: 7, dy: -4 }], width: 3, front: true }],
  zone: { joint: 'nearHip', toward: 'nearKnee', at: 0.55 },
  cues: ['La otra pierna larga y apoyada.', 'La cadera no se despega del piso.', 'Fuerza suave, sin dolor.'],
}

/* ── vistas desde arriba ── */

function fromTop(name: string, poses: Shape[][], phases: Phase[], cues: string[], still = 1): SketchFigure {
  return { name, aliases: [], view: 'sketch', viewLabel: FROM_ABOVE, poses, phases, still, cues }
}

/** Mariposa: plantas juntas adelante y el tronco va hacia los pies (hacia arriba en el dibujo). `out` de 0 a 1. */
function butterfly(out: number): Shape[] {
  const chest = 140 - out * 36
  const knee = 62 - out * 8
  return [
    stroke('body', 6, [110, 152], [knee, 122], [113, 92]), stroke('body', 6, [130, 152], [240 - knee, 122], [127, 92]),
    stroke('body', 8, [113, 92], [116, 76]), stroke('body', 8, [127, 92], [124, 76]),
    stroke('body', 6, [110, 152], [130, 152]),
    stroke('body', 6, [120, 152], [120, chest]),
    stroke('body', 5, [98, chest], [142, chest]),
    stroke('body', 4, [98, chest], [92, (chest + 92) / 2], [112, 92]), stroke('body', 4, [142, chest], [148, (chest + 92) / 2], [128, 92]),
    ring('body', 4, [120, chest - 12], 13, 'surface'),
    arrow([196, 160], [196, 112]),
  ]
}

/** Posición del niño con las rodillas abiertas: la cadera va hacia los talones y las manos quedan adelante. */
function child(back: number): Shape[] {
  const hip = 112 + back * 40
  const chest = hip - 46
  return [
    stroke('body', 6, [108, hip], [62, 112], [113, 170]), stroke('body', 6, [132, hip], [178, 112], [127, 170]),
    stroke('body', 8, [113, 170], [118, 180]), stroke('body', 8, [127, 170], [122, 180]),
    stroke('body', 6, [108, hip], [132, hip]),
    stroke('body', 6, [120, hip], [120, chest]),
    stroke('body', 5, [100, chest], [140, chest]),
    stroke('body', 4, [100, chest], [95, (chest + 20) / 2], [102, 20]), stroke('body', 4, [140, chest], [145, (chest + 20) / 2], [138, 20]),
    ring('body', 4, [120, chest - 16], 13, 'surface'),
    arrow([204, 112], [204, 156]),
  ]
}

/** Boca arriba a lo largo del rodillo: los brazos pasan de apuntar al techo a abrirse hacia el piso. `open` de 0 a 1. */
export function rollerChest(open: number, half = 12): Shape[] {
  const arm = (side: 1 | -1) => {
    const hand: Pt = [120 + side * (8 + 84 * open), 78 - 2 * open]
    return [
      stroke('body', 4, [120 + side * 20, 78], [120 + side * (16 + 36 * open), 80 + 6 * open], hand),
      ring('body', 3, hand, 4, 'tone'),
    ]
  }
  return [
    stroke('gear', 3, [120 - half, 30], [120 + half, 30], [120 + half, 148], [120 - half, 148], [120 - half, 30]),
    stroke('body', 6, [110, 140], [96, 164], [100, 188]), stroke('body', 6, [130, 140], [144, 164], [140, 188]),
    stroke('body', 6, [110, 140], [130, 140]),
    stroke('body', 6, [120, 140], [120, 78]),
    stroke('body', 5, [100, 78], [140, 78]),
    ...arm(-1), ...arm(1),
    ring('body', 4, [120, 52], 14, 'surface'),
  ]
}

/** Boca arriba con las rodillas flexionadas apretando una pelota. `press` de 0 a 1. */
function ballSqueeze(press: number): Shape[] {
  const half = 19 - press * 5
  return [
    stroke('floor', 3, [66, 12], [174, 12], [174, 197], [66, 197], [66, 12]),
    ring('gear', 3, [120, 146], 18 - press * 4),
    stroke('body', 6, [108, 102], [120 - half, 146], [103, 186]), stroke('body', 6, [132, 102], [120 + half, 146], [137, 186]),
    stroke('body', 8, [103, 186], [102, 193]), stroke('body', 8, [137, 186], [138, 193]),
    stroke('body', 6, [108, 102], [132, 102]),
    stroke('body', 6, [120, 102], [120, 56]),
    stroke('body', 5, [100, 56], [140, 56]),
    stroke('body', 4, [100, 56], [86, 82], [84, 110]), stroke('body', 4, [140, 56], [154, 82], [156, 110]),
    ring('body', 4, [120, 34], 14, 'surface'),
    arrow([62, 146], [82 + press * 8, 146]), arrow([178, 146], [158 - press * 8, 146]),
  ]
}

/* Boca abajo en el banco, dibujando letras con los brazos: [codo, mano] del lado derecho. */
type Arm = [Pt, Pt]
export const [REST, Y, T, W]: Arm[] = [
  [[144, 96], [142, 110]],
  [[162, 52], [180, 24]],
  [[174, 76], [208, 76]],
  [[166, 100], [184, 64]],
]
export function letters([elbow, [x, y]]: Arm): Shape[] {
  const arm = (side: 1 | -1): Shape[] => {
    const at = ([px, py]: Pt): Pt => [120 + side * (px - 120), py]
    const hand = at([x, y])
    return [
      stroke('body', 4, at([140, 76]), at(elbow), hand),
      stroke('gear', 4, [hand[0] - 7, hand[1]], [hand[0] + 7, hand[1]]),
      stroke('gear', 7, [hand[0] - 7, hand[1] - 3], [hand[0] - 7, hand[1] + 3]), stroke('gear', 7, [hand[0] + 7, hand[1] - 3], [hand[0] + 7, hand[1] + 3]),
    ]
  }
  return [
    stroke('gear', 3, [107, 66], [133, 66], [133, 150], [107, 150], [107, 66]),
    stroke('body', 6, [111, 134], [106, 164], [104, 190]), stroke('body', 6, [129, 134], [134, 164], [136, 190]),
    stroke('body', 6, [111, 134], [129, 134]),
    stroke('body', 6, [120, 134], [120, 76]),
    stroke('body', 5, [100, 76], [140, 76]),
    ...arm(-1), ...arm(1),
    ring('body', 4, [120, 52], 14, 'surface'),
  ]
}
const ytwPhases: Phase[] = ['Subí en Y', 'Subí en T', 'Subí en W'].flatMap((text, i) => [
  { to: i + 1, seconds: 1.2, text },
  { to: i + 1, seconds: 1, text },
  { to: 0, seconds: 1.2, text: 'Bajá despacio' },
])

const topViews: SketchFigure[] = [
  fromTop('Postura de la mariposa con inclinación', [butterfly(0), butterfly(1)], reps(3, 5, 2, ['Plantas juntas, pecho adelante', 'Respirá y sostené', 'Volvé despacio']),
    ['Inclinate desde la cadera, con la espalda larga.', 'Las rodillas caen solas: no las empujes.']),
  fromTop('Aductores en posición del niño con las rodillas abiertas', [child(0), child(1)], reps(3, 5, 2, ['Cadera hacia los talones', 'Sentí los aductores y respirá', 'Volvé adelante']),
    ['Rodillas abiertas y los dedos gordos juntos.', 'Brazos largos adelante.', 'Sin dolor en la rodilla.']),
  fromTop('Apertura de pecho acostado sobre un foam roller a lo largo', [rollerChest(0), rollerChest(1)], reps(3, 6, 3, ['Abrí los brazos', 'Respirá y dejalos caer', 'Juntá arriba']),
    ['Cabeza y cadera apoyadas en el rodillo.', 'La lumbar no se arquea.', 'Si tira el hombro, abrí menos.']),
  fromTop('Aducción de cadera acostado apretando una pelota entre las rodillas', [ballSqueeze(0), ballSqueeze(1)], reps(1, 5, 1.5, ['Apretá la pelota', 'Sostené 5 segundos', 'Aflojá']),
    ['Apretá con las rodillas, sin aguantar el aire.', 'Espalda apoyada y pies quietos.']),
  fromTop('Y-T-W boca abajo en banco con mancuernas livianas', [REST, Y, T, W].map(letters), ytwPhases,
    ['Mancuernas livianas.', 'Juntá las escápulas sin encoger los hombros.', 'La frente mira al piso.'], 2),
]

/* ── en cuatro apoyos, visto desde atrás: la rodilla se abre al costado ── */

/** La cadera y los hombros no se mueven; `knee`, `ankle` y `toe` son de la pierna que trabaja. */
function fromBehind(knee: Pt, ankle: Pt, toe: Pt): Shape[] {
  return [
    stroke('floor', 2, [24, 182], [216, 182]),
    { type: 'line', points: [[56, 116], [208, 116]], tone: 'care', width: 2, dash: '4 5' },
    stroke('far', 5, [100, 80], [78, 140], [72, 178]), stroke('far', 5, [140, 80], [162, 140], [168, 178]),
    ring('far', 4, [120, 58], 13, 'surface'),
    stroke('far', 5, [100, 80], [140, 80]),
    stroke('body', 6, [120, 80], [120, 116]),
    stroke('body', 6, [102, 116], [100, 172]), stroke('body', 8, [100, 172], [101, 179]),
    stroke('body', 6, [102, 116], [138, 116]),
    stroke('body', 6, [138, 116], knee, ankle), stroke('body', 8, ankle, toe),
  ]
}

const hydrants: SketchFigure = {
  name: 'Círculos de rodilla en cuadrupedia (fire hydrants)',
  aliases: [],
  view: 'sketch',
  viewLabel: 'Visto desde atrás',
  poses: [
    fromBehind([140, 172], [139, 176], [139, 180]),
    fromBehind([192, 136], [186, 162], [187, 170]),
    fromBehind([184, 104], [182, 132], [183, 140]),
    fromBehind([160, 154], [156, 172], [156, 179]),
  ],
  phases: [
    { to: 1, seconds: 1.4, text: 'Abrí la rodilla al costado' },
    { to: 2, seconds: 1.2, text: 'Dibujá el círculo arriba', linear: true },
    { to: 3, seconds: 1.2, text: 'Seguí el círculo al bajar', linear: true },
    { to: 0, seconds: 1, text: 'Volvé al piso' },
  ],
  still: 1,
  cues: ['La rodilla sigue doblada a 90°.', 'La cadera nivelada, sin volcarte al otro lado.', 'Hacé los dos sentidos.'],
}

/* ── rotación externa acostado de lado, mirando de frente a la persona ── */

const lyingArm = (angle: number, fore: number): Pose => ({
  anchor: [134, 162], torso: -90, leg: [-84, -92], foot: 100, farLeg: [-80, -84], farFoot: 100,
  arm: [72, angle], armShort: [1, fore], farArm: [270, 270],
})
const sideRotation: BodyFigure = {
  name: 'Rotación externa con mancuerna liviana acostado de lado',
  aliases: [],
  view: 'side',
  anchor: 'hip',
  fixed: ['hip', 'shoulder', 'nearElbow'],
  // el antebrazo pasa de delante de la panza (se ve corto) a apuntar al techo
  poses: [lyingArm(180, 0.32), lyingArm(180, 0.05), lyingArm(0, 0.05), lyingArm(0, 1)],
  phases: [
    { to: 1, seconds: 0.6, text: 'Girá hacia arriba', linear: true },
    { to: 2, seconds: 0, text: 'Girá hacia arriba' },
    { to: 3, seconds: 1.2, text: 'Girá hacia arriba', linear: true },
    { to: 3, seconds: 0.5, text: 'Codo pegado' },
    { to: 2, seconds: 1.4, text: 'Bajá despacio', linear: true },
    { to: 1, seconds: 0, text: 'Bajá despacio' },
    { to: 0, seconds: 0.7, text: 'Bajá despacio', linear: true },
    { to: 0, seconds: 0.4, text: 'Bajá despacio' },
  ],
  still: 3,
  gear: [{ kind: 'dumbbells', only: 'near' }],
  zone: { joint: 'nearShoulder' },
  cues: ['Codo doblado a 90° y pegado al costado.', 'Solo gira el antebrazo.', 'Mancuerna liviana y sin dolor.'],
}

export const MOVILIDAD: Figure[] = [
  ...topViews, sideRotation,
  quadAndAnkle, sideAndAlphabet, standingFlexor, quadCars, hydrants, benchSplit, strapHamstring,
  ...releases,
  hipCars('CARs de cadera y tobillo', true, ['Rango máximo y controlado, sin mover la pelvis.', 'Sumá un círculo de tobillo.', 'Agarrate de la pared.']),
  hipCars('CARs de cadera', false, ['Rango máximo y controlado, sin mover la pelvis.', 'Agarrate de la pared.']),
  shoulderCars, dorsiflexion, bandDorsiflexion, ...breaths, couch, lowLunge, halfSplit, chest,
  cossack, columnCossack, ...PRIMEROS_PLANOS,
]
