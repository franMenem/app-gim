/* Strength and power. */
import type { BodyFigure, Gear, Phase, Pose } from '../types'
import { BASE } from './base'
import { barPath, anchoredBand, feet, front, hands, lower, pulley, reps, standing, upright, variant } from './common'
import { PUSH_UPS } from './pushUps'

const base = (name: string) => BASE.find((f) => f.name.startsWith(name))!

/* ── shared pieces ── */

const slamPose: Pose = { anchor: [100, 176], torso: 58, leg: [22, -64], arm: { rel: [24, 42], bend: 1 } }

const slam: BodyFigure = {
  name: 'Med Ball Slam',
  aliases: [],
  view: 'side',
  scale: 0.8,
  anchor: 'nearAnkle',
  fixed: [...feet],
  poses: [
    { anchor: [100, 176], torso: -3, neck: 12, leg: [1, -3], arm: { rel: [6, -53.4], bend: 1 } },
    slamPose,
    { ...slamPose, ball: [152, 168] },
  ],
  phases: [
    { to: 1, seconds: 0.45, text: 'Golpe abajo con todo' },
    { to: 2, seconds: 0.25, text: 'Golpe abajo con todo' },
    { to: 2, seconds: 0.4, text: 'Golpe abajo con todo' },
    { to: 0, seconds: 1, text: 'Juntala y extendete arriba' },
    { to: 0, seconds: 0.5, text: 'Extensión completa, sin saltar' },
  ],
  still: 2,
  gear: [{ kind: 'ball', radius: 10 }, { kind: 'path', points: [[186, 90], [186, 150]] }, { kind: 'path', points: [[179, 140], [186, 150], [193, 140]] }],
  zone: lower,
  cues: ['Extensión completa arriba y golpe abajo.', 'Sin saltar: los pies no se despegan.', 'Para juntarla, doblá cadera y rodillas.'],
}

const landmineRack: Pose = { anchor: [92, 176], torso: 6, leg: [3, -5], arm: { rel: [14, -6], bend: 1 }, farArm: [182, 176] }
const landmineTop: Pose = { anchor: [92, 176], torso: 10, leg: [9, -3], arm: { rel: [34, -41], bend: 1 }, farArm: [196, 192] }
const landmineGear: Gear[] = [
  { kind: 'path', points: [[226, 173], 'nearHand'], width: 4, front: true },
  { kind: 'disc', at: [226, 173], r: 4, solid: true },
  { kind: 'disc', at: 'nearHand', r: 8, width: 4, front: true },
]

const landmine: BodyFigure = {
  name: 'Landmine Push Press explosivo',
  aliases: ['Landmine Push Press'],
  view: 'side',
  scale: 0.9,
  anchor: 'nearAnkle',
  fixed: [...feet],
  poses: [landmineRack, { ...landmineRack, torso: 9, leg: [16, -32] }, landmineTop],
  phases: [
    { to: 1, seconds: 0.5, text: 'Impulso chico de piernas' },
    { to: 2, seconds: 0.4, text: 'Empujá arriba y adelante' },
    { to: 2, seconds: 0.4, text: 'Empujá arriba y adelante' },
    { to: 0, seconds: 1.3, text: 'Bajá controlado' },
    { to: 0, seconds: 0.4, text: 'Bajá controlado' },
  ],
  still: 2,
  gear: landmineGear,
  zone: lower,
  cues: ['Impulso chico de piernas, sin despegar los pies.', 'Abdomen apretado: no arquees la espalda.', 'Empujá arriba y adelante, como un remate.'],
}

/* Rotation seen from the front: you load onto one side and the back foot pivots toward the other. */
const rotationLoad: Pose = {
  anchor: [114, 93], torso: -8, leg: { to: [142, 174], bend: -1 }, farLeg: { to: [96, 174], bend: 1 },
  foot: 100, farFoot: 260, arm: { to: [88, 89], bend: -1 }, farArm: { to: [84, 87], bend: 1 },
}
const rotationRelease: Pose = {
  anchor: [124, 93], torso: 8, leg: { to: [142, 174], bend: -1 }, farLeg: { to: [106, 163], bend: 1 },
  foot: 100, farFoot: 165, arm: { to: [172, 74], bend: -1 }, farArm: { to: [163, 76], bend: 1 },
}

const rotationalThrow: BodyFigure = {
  name: 'Lanzamiento rotacional de balón medicinal contra pared',
  aliases: [],
  view: 'front',
  anchor: 'hip',
  fixed: ['nearAnkle'],
  poses: [rotationLoad, rotationRelease, { ...rotationRelease, ball: [214, 68] }],
  phases: [
    { to: 1, seconds: 0.4, text: 'Girá desde la cadera' },
    { to: 2, seconds: 0.4, text: 'Soltá contra la pared' },
    { to: 2, seconds: 0.3, text: 'El pie de atrás pivota' },
    { to: 0, seconds: 1, text: 'Recibí y cargá la cadera' },
    { to: 0, seconds: 0.5, text: 'Recibí y cargá la cadera' },
  ],
  still: 1,
  gear: [{ kind: 'wall', x: 230 }, { kind: 'ball', radius: 10 }],
  zone: { joint: 'farKnee' },
  cues: ['Girá desde la cadera; los brazos acompañan.', 'El pie de atrás pivota: nunca clavado con la rodilla torsionada.', 'Abdomen firme y espalda neutra.'],
}

const rowSupport = { farLeg: [90, -35] as [number, number], farFoot: 270, farArm: { to: [142, 130] as [number, number], bend: 1 as const } }

const oneArmRow: BodyFigure = {
  name: 'Remo con mancuerna unilateral',
  aliases: [],
  view: 'side',
  anchor: 'nearAnkle',
  fixed: ['nearAnkle', 'farKnee', 'farHand'],
  poses: [
    { anchor: [90, 176], torso: 80, leg: [8, -20], arm: { rel: [2, 53], bend: 1 }, ...rowSupport },
    { anchor: [90, 176], torso: 80, leg: [8, -20], arm: { rel: [-18, 20], bend: 1 }, ...rowSupport },
  ],
  phases: reps(1, 0.4, 2, ['Codo hacia la cadera', 'Apretá la espalda', 'Bajá en 2 segundos']),
  still: 1,
  gear: [{ kind: 'bench', from: [56, 135], to: [168, 135] }, { kind: 'dumbbells', only: 'near' }],
  zone: lower,
  cues: ['Espalda plana, pecho mirando al piso.', 'Llevá el codo hacia la cadera.', 'No gires el tronco para subir el peso.'],
}

const lateralRaise: BodyFigure = {
  name: 'Elevaciones laterales',
  aliases: [],
  view: 'front',
  anchor: 'hip',
  fixed: [...feet],
  poses: [front([172, 176]), front([95, 91])],
  phases: reps(2, 0.3, 3, ['Subí en 2 segundos', 'A la altura del hombro', 'Bajá en 3 segundos']),
  still: 1,
  gear: [{ kind: 'dumbbells' }],
  zone: { joint: 'nearShoulder' },
  cues: ['Subí hasta la altura del hombro, no más.', 'Codos apenas flexionados, sin balanceo.', 'Bajá en 3 segundos.'],
}

const seatedFront = { anchor: [120, 122] as [number, number], legShort: [1, 0.25] as [number, number], leg: [-6, -40] as [number, number], farLeg: [6, 40] as [number, number] }

const faceStand: Pose = { anchor: [88, 176], torso: -4, leg: [4, -6], arm: { rel: [50, -12], bend: -1 } }

const facePull: BodyFigure = {
  name: 'Face Pull en polea',
  aliases: ['Face Pull'],
  view: 'side',
  anchor: 'nearAnkle',
  fixed: [...feet],
  poses: [faceStand, { ...faceStand, arm: { rel: [-2, -20], bend: -1 } }],
  phases: reps(1.5, 1, 2, ['Tirá hacia la cara', 'Codos altos, 2 segundos', 'Volvé despacio']),
  still: 1,
  gear: pulley([214, 40], 'nearHand', 228),
  zone: { joint: 'shoulder' },
  cues: ['Codos altos, a la altura de los hombros o más.', 'Llevá las manos al costado de la cara.', 'Carga liviana, sin echarte atrás.'],
}

const pullApart: BodyFigure = {
  name: 'Band Pull-Apart',
  aliases: [],
  view: 'front',
  anchor: 'hip',
  fixed: [...feet],
  poses: [front([104, 98], { armShort: [0.3, 0.3] }), front([104, 98])],
  phases: reps(2, 0.5, 2, ['Abrí la banda', 'Juntá las escápulas', 'Volvé despacio']),
  still: 1,
  gear: [{ kind: 'path', points: ['farHand', 'nearHand'], front: true }],
  zone: { joint: 'shoulder' },
  cues: ['Juntá las escápulas al abrir.', 'Brazos a la altura del pecho, sin encoger los hombros.', 'Volvé despacio, sin soltar la banda.'],
}

const rotationArm = (short: number): Pose => front([180, 90], { farArm: [182, 180], armShort: [1, short] })

const externalRotation: BodyFigure = {
  name: 'Rotación externa con banda (codo pegado)',
  aliases: ['Rotación externa con banda'],
  view: 'front',
  anchor: 'hip',
  fixed: [...feet, 'nearElbow'],
  poses: [rotationArm(0.2), rotationArm(1)],
  phases: reps(2, 0.3, 2, ['Girá el antebrazo hacia afuera', 'Codo pegado', 'Volvé en 2 segundos']),
  still: 1,
  gear: anchoredBand([60, 71], 'nearHand', 54),
  zone: { joint: 'nearElbow' },
  cues: ['Codo pegado al cuerpo y doblado a 90°.', 'Solo se mueve el antebrazo.', 'Banda liviana y sin dolor.'],
}

/* Close-grip pull-ups: front view, with the hands together. */
const chinHands = { arm: { to: [130, 24] as [number, number], bend: 1 as const }, farArm: { to: [110, 24] as [number, number], bend: -1 as const } }
const chinUp: BodyFigure = {
  ...base('Dominadas'),
  name: 'Dominadas supinas agarre cerrado (chin-ups)',
  aliases: ['Chin-ups'],
  poses: [
    { ...base('Dominadas').poses[0], ...chinHands },
    { ...base('Dominadas').poses[1], anchor: [120, 31], ...chinHands, armShort: [0.7, 0.7] },
  ],
  phases: reps(1, 0.4, 3, ['Subí', 'Mentón sobre la barra', 'Bajá en 3 segundos']),
  cues: ['Palmas hacia vos, manos juntas.', 'Bajá en 3 segundos hasta estirar los brazos.', 'Sin balanceo.'],
}

const ringPose = (a: number): Pose => ({ anchor: [170, 174], torso: a, leg: [a, a], foot: 40, arm: { to: [108, 46], bend: 1 } })
const ringCurl: BodyFigure = {
  name: 'Curl corporal en anillas o barra baja',
  aliases: ['Curl corporal en anillas'],
  view: 'side',
  anchor: 'nearAnkle',
  fixed: [...feet, ...hands],
  poses: [ringPose(-48), ringPose(-35)],
  phases: reps(1.5, 0.5, 2, ['Manos a la frente', 'Codos altos y quietos', 'Bajá controlado']),
  still: 1,
  gear: [{ kind: 'path', points: [[108, 4], 'nearHand'], width: 2 }, { kind: 'disc', at: 'nearHand', r: 6, front: true }],
  zone: { joint: 'nearElbow' },
  cues: ['Cuerpo en tabla, de talones a cabeza.', 'Codos altos y quietos.', 'Llevá las manos a la frente.'],
}

const curlDown: Pose = { ...standing(110), arm: [180, 172] }
const curlUp: Pose = { ...standing(110), arm: [184, 22] }
const curl = (name: string, cues: string[], gear: Gear[]): BodyFigure => ({
  name,
  aliases: [],
  view: 'side',
  anchor: 'nearAnkle',
  fixed: [...feet, 'nearElbow'],
  poses: [curlDown, { ...curlUp, arm: [180, 22] }],
  phases: reps(1.5, 0.3, 2.5, ['Subí sin mover el codo', 'Apretá arriba', 'Bajá controlado']),
  still: 1,
  gear,
  zone: { joint: 'nearElbow' },
  cues,
})

const hammer: BodyFigure = {
  ...curl('Curl martillo', ['Palmas mirándose durante todo el recorrido.', 'Codos pegados al cuerpo y quietos.', 'Sin balancear el tronco.'], upright()),
  aliases: ['Curl martillo mancuernas'],
}
const supinating = curl('Curl con mancuernas supinando', ['Girá la palma hacia arriba mientras subís.', 'Codos quietos, sin balanceo.', 'Bajá en 3 segundos.'], [
  { kind: 'disc', at: 'nearHand', r: 8, width: 4, front: true },
  { kind: 'disc', at: 'nearHand', r: 2, solid: true, front: true },
])
const barCurl: BodyFigure = {
  ...curl('Curl con barra recta de pie', ['Codos pegados al cuerpo y quietos.', 'Sin balancear el tronco.'], [{ kind: 'bar', at: 'hands', radius: 12 }]),
  aliases: ['Curl barra recta', 'Curl con barra (misma barra)'],
}

const seat: Gear[] = [{ kind: 'bench', from: [94, 139], to: [132, 139] }, { kind: 'disc', at: { at: 'nearKnee', dx: -14, dy: -9 }, r: 6, solid: true, front: true }]
const pullSeat: Pose = { anchor: [110, 134], torso: -10, leg: [0, -90], arm: { rel: [14, -52], bend: 1 } }
const pulldown: BodyFigure = {
  name: 'Jalón al pecho agarre neutro',
  aliases: [],
  view: 'side',
  scale: 0.9,
  anchor: 'hip',
  fixed: ['hip', ...feet],
  poses: [pullSeat, { ...pullSeat, torso: -14, arm: { rel: [17, -2], bend: 1 } }],
  phases: reps(1, 0.4, 2.5, ['Codos hacia las costillas', 'Barra al pecho', 'Subí controlando']),
  still: 1,
  gear: [...seat, ...pulley([128, 14], 'nearHand', 196), { kind: 'disc', at: 'nearHand', r: 5, solid: true, front: true }],
  zone: { joint: 'shoulder' },
  cues: ['Llevá los codos abajo, hacia las costillas.', 'Pecho alto, sin echarte hacia atrás.', 'Estirá los brazos controlando la subida.'],
}

const sitting: Pose = { anchor: [70, 176], torso: 8, leg: [0, -90], arm: [176, 168] }
const seatedJump: BodyFigure = {
  ...base('Box Jump al cajón'),
  name: 'Box Jump sentado al cajón',
  aliases: ['Box Jump sentado'],
  poses: [sitting, { ...sitting, torso: 40, arm: [228, 222] }, base('Box Jump al cajón').poses[2], base('Box Jump al cajón').poses[3]],
  phases: [
    { to: 1, seconds: 0.7, text: 'Sentado, llevá los brazos atrás' },
    { to: 2, seconds: 0.6, text: 'Saltá sin contramovimiento', lift: 26 },
    { to: 2, seconds: 0.8, text: 'Aterrizá suave' },
    { to: 3, seconds: 0.8, text: 'Parate arriba' },
    { to: 3, seconds: 1.8, text: 'Bajá caminando, nunca saltando' },
    { to: 0, seconds: 0, text: 'Bajá caminando, nunca saltando' },
    { to: 0, seconds: 1, text: 'Sentate de nuevo' },
  ],
  gear: [{ kind: 'bench', from: [24, 149], to: [54, 149] }, { kind: 'box', x: 140, y: 134, width: 62 }],
  cues: ['Arrancá sentado: sin contramovimiento.', 'Aterrizá suave, con los dos pies y las rodillas afuera.', 'Bajá caminando, nunca saltando.'],
}

const inclineBarbell = variant(base('Press inclinado con mancuernas'), {
  name: 'Press inclinado con barra',
  gear: [...base('Press inclinado con mancuernas').gear.slice(0, 2), { kind: 'bar', at: 'hands', radius: 15 }],
  cues: ['Banco a 30°: apunta a la parte alta del pecho.', 'Escápulas juntas contra el banco.', 'Bajá en 3 segundos y empujá explosivo.'],
})

const stepStart: Pose = { anchor: [121, 113.5], torso: 16, leg: { to: [150, 144], bend: -1 }, farLeg: { to: [108, 174], bend: -1 }, arm: [180, 178] }
const stepTop: Pose = { anchor: [150, 81.5], torso: 3, leg: { to: [150, 144], bend: -1 }, farLeg: { to: [141, 144], bend: -1 }, arm: [180, 178] }
const stepUp: BodyFigure = {
  name: 'Step-Up al cajón (rodilla a 90°)',
  aliases: ['Step-Up al cajón'],
  view: 'side',
  scale: 0.75,
  anchor: 'hip',
  fixed: ['nearAnkle'],
  poses: [stepStart, stepTop],
  phases: reps(1.4, 0.6, 2, ['Subí empujando con la de arriba', 'Cadera estirada', 'Bajá en 2 segundos']),
  still: 0,
  gear: [{ kind: 'box', x: 133, y: 148, width: 56 }],
  zone: { joint: 'nearKnee' },
  cues: ['Todo el pie arriba y la rodilla siguiendo la punta.', 'Sin impulso con la pierna de abajo.', 'Hacé los dos lados.'],
}

/* Bike: four pedal positions; the far leg is half a revolution behind. */
const PEDAL: Array<[number, number]> = [[128, 134], [144, 150], [128, 166], [112, 150]]
const bikePose = (i: number): Pose => ({
  anchor: [100, 102], torso: 42, leg: { to: PEDAL[i], bend: -1 }, farLeg: { to: PEDAL[(i + 2) % 4], bend: -1 }, arm: { to: [156, 92], bend: 1 },
})
const pedalling = (seconds: number, text: string): Phase[] => [1, 2, 3, 0].map((to) => ({ to, seconds, text, linear: true }))
const bike: BodyFigure = {
  name: 'Sprints en bici Assault / spinning',
  aliases: ['Sprints en bici'],
  view: 'side',
  anchor: 'hip',
  fixed: ['hip', ...hands],
  poses: [0, 1, 2, 3].map(bikePose),
  phases: pedalling(0.15, '8 segundos a fondo'),
  still: 0,
  gear: [
    { kind: 'disc', at: [172, 154], r: 22, width: 4 },
    { kind: 'path', points: [[92, 178], [196, 178]], width: 4 },
    { kind: 'path', points: [[100, 108], [128, 150], [172, 154], [158, 92]], width: 4 },
    { kind: 'path', points: [[128, 150], [122, 178]], width: 4 },
    { kind: 'path', points: [[90, 107], [112, 107]], width: 5 },
    { kind: 'disc', at: [128, 150], r: 16, tone: 'floor', width: 2 },
  ],
  zone: { joint: 'nearKnee' },
  cues: ['Sentado: potencia sin un solo impacto.', '8 segundos a fondo y 52 suaves.', 'Asiento alto: rodilla apenas flexionada abajo.'],
}

/* Seated calf raise: the forefoot resting on a block and the heel goes up. */
const calfPose = (ankle: [number, number], foot: number, hand: [number, number]): Pose => ({
  anchor: [104, 132], torso: 2, leg: { to: ankle, bend: -1 }, foot, arm: { to: hand, bend: 1 },
})
const calfSeat: Gear[] = [{ kind: 'bench', from: [88, 138], to: [120, 138] }, { kind: 'path', points: [[160, 175], [180, 175]], width: 7 }]
const seatedCalf: BodyFigure = {
  name: 'Calf Raise sentado (sóleo)',
  aliases: ['Calf Raise sentado'],
  view: 'side',
  anchor: 'hip',
  fixed: ['hip'],
  poses: [calfPose([152.8, 174], 74, [141, 122]), calfPose([154.5, 161], 126, [139, 112])],
  phases: reps(2, 1, 3, ['Subí el talón en 2 segundos', 'Frená arriba', 'Bajá en 3 segundos']),
  still: 1,
  gear: [...calfSeat, { kind: 'disc', at: { at: 'nearKnee', dy: -8 }, r: 7, solid: true, front: true }],
  zone: { joint: 'nearAnkle' },
  cues: ['Subí alto y bajá lento hasta estirar.', 'La punta apoyada; el talón se mueve libre.', 'Hasta 3/10 de dolor está permitido.'],
}

/* ── alternatives: the same pose with different equipment or support ── */

const squat = base('Back Squat')
const gobletArms = { arm: { rel: [13, 15] as [number, number], bend: 1 as const } }
const goblet = variant(squat, {
  name: 'Sentadilla goblet con mancuerna pesada',
  poses: squat.poses.map((p) => ({ ...p, ...gobletArms })),
  gear: upright(),
  cues: ['Mancuerna pegada al pecho.', 'Muslo paralelo al piso; las rodillas siguen la punta del pie.', 'Bajá en 3 segundos.'],
})

const bench = base('Press banca con barra')
const elevation = base('Elevación de talón unipodal')
const deadlift = base('Peso muerto convencional')
const rdl = base('Peso muerto rumano')
const press = base('Press militar')
const swing = base('Kettlebell Swing')
const chestThrow = base('Lanzamiento de balón medicinal de pecho')
const pullUp = base('Dominadas')

const assisted: Gear = { kind: 'path', points: [[120, 24], { at: 'nearAnkle', dy: -2 }, 'farAnkle'], width: 2.5, front: true }

const variants: BodyFigure[] = [
  goblet,
  variant(goblet, {
    name: 'Sentadilla goblet con subida explosiva sin despegar los pies',
    phases: reps(2, 0.4, 0.6, ['Bajá controlado', 'Muslo paralelo al piso', 'Subí explosivo, pies en el piso']),
    cues: ['Los pies no se despegan del piso.', 'Las rodillas siguen la punta del pie.'],
  }),
  variant(squat, {
    name: 'Sentadilla frontal con barra',
    poses: squat.poses.map((p) => ({ ...p, arm: { rel: [14, -3], bend: 1 } })),
    gear: [{ kind: 'bar', at: 'shoulders', radius: 14, offset: [9, 2] }],
    cues: ['Barra adelante, sobre los hombros, codos altos.', 'Muslo paralelo al piso; las rodillas siguen la punta del pie.'],
  }),
  variant(bench, {
    name: 'Press banca con mancuernas',
    gear: [bench.gear[0], { kind: 'dumbbells' }],
    cues: ['Escápulas juntas y apoyadas en el banco.', 'Codos a unos 45° del cuerpo.', 'Bajá en 3 segundos.'],
  }),
  variant(bench, {
    name: 'Press de banca agarre cerrado con barra',
    cues: ['Manos al ancho de hombros.', 'Codos cerca del cuerpo.', 'Pies firmes en el piso.'],
  }),
  variant(chestThrow, {
    name: 'Press de pecho explosivo con banda elástica',
    poses: chestThrow.poses.slice(0, 2),
    phases: reps(0.4, 0.4, 1.2, ['Empujá explosivo', 'Brazos al frente', 'Volvé controlando']),
    gear: anchoredBand([34, 70], 'nearHand', 28),
    cues: ['De pie, con los pies firmes.', 'Abdomen apretado: no arquees la espalda.'],
  }),
  variant(elevation, {
    name: 'Elevación de talón a dos piernas con toalla bajo los dedos',
    poses: elevation.poses.map((p) => ({ ...p, farLeg: p.leg, farFoot: p.foot })),
    fixed: ['nearToe', 'farToe'],
    gear: elevation.gear.filter((g) => g.kind !== 'dumbbells'),
    cues: ['Toalla enrollada bajo los dedos de los dos pies.', 'Sube 3 segundos, 2 arriba, baja 3.', 'Hasta 3/10 de dolor está permitido.'],
  }),
  variant(deadlift, {
    name: 'Peso muerto con mancuernas pesadas',
    gear: [{ kind: 'dumbbells' }],
    cues: ['Si la espalda se redondea, la serie termina ahí.', 'Las mancuernas van pegadas a las piernas.'],
  }),
  variant(rdl, {
    name: 'RDL con mancuernas',
    gear: [{ kind: 'dumbbells' }],
    cues: ['Espalda neutra: si se redondea, la serie termina ahí.', 'Las mancuernas rozan las piernas.'],
  }),
  variant(press, {
    name: 'Press militar con mancuernas de pie',
    gear: [{ kind: 'dumbbells' }],
    cues: ['Glúteo y abdomen apretados.', 'Sin impulso de piernas.', 'No arquees la espalda baja.'],
  }),
  variant(swing, {
    name: 'Swing con mancuerna agarrada con las dos manos',
    gear: upright(),
    cues: ['Es una bisagra de cadera, no una sentadilla.', 'Agarrá la mancuerna de la cabeza, con las dos manos.', 'Espalda neutra.'],
  }),
  variant(pullUp, {
    name: 'Dominadas con banda de asistencia',
    gear: [...pullUp.gear, assisted],
    cues: ['Bajá controlado hasta estirar los brazos.', 'Sin balanceo ni patadas.'],
  }),
  variant(pullUp, {
    name: 'Dominadas con agarre neutro y banda de asistencia',
    gear: [...pullUp.gear, assisted],
    cues: ['Palmas mirándose.', 'Bajá controlado hasta estirar los brazos.'],
  }),
  variant(chinUp, {
    name: 'Chin-ups con banda de asistencia',
    gear: [...chinUp.gear, assisted],
    cues: ['Palmas hacia vos, manos juntas.', 'Bajá en 3 segundos hasta estirar los brazos.'],
  }),
  variant(pulldown, {
    name: 'Jalón al pecho agarre ancho, pesado 4×6',
    cues: ['Agarre ancho; codos abajo.', 'Pecho alto, sin echarte hacia atrás.'],
  }),
  variant(landmine, {
    name: 'Press landmine a un brazo sin impulso',
    poses: [landmineRack, landmineTop],
    phases: reps(1.2, 0.4, 1.8, ['Empujá arriba y adelante', 'Brazo estirado', 'Bajá controlado']),
    still: 1,
    cues: ['Sin impulso de piernas.', 'Abdomen apretado: no arquees la espalda.'],
  }),
  variant(rotationalThrow, {
    name: 'Golpe rotacional con banda anclada, girando desde la cadera',
    poses: [rotationLoad, rotationRelease],
    phases: reps(0.5, 0.4, 1.4, ['Girá desde la cadera', 'El pie de atrás pivota', 'Volvé controlando']),
    gear: anchoredBand([36, 80], 'nearHand', 30),
    cues: ['Girá desde la cadera; los brazos acompañan.', 'El pie de atrás pivota: nunca clavado.'],
  }),
  variant(facePull, {
    name: 'Face pull con banda anclada',
    gear: anchoredBand([214, 40], 'nearHand', 228),
    cues: facePull.cues,
  }),
  variant(externalRotation, {
    name: 'Rotación externa en polea baja con el codo pegado',
    gear: pulley([60, 71], 'nearHand', 48),
    cues: ['Codo pegado al cuerpo y doblado a 90°.', 'Solo se mueve el antebrazo.'],
  }),
  variant(lateralRaise, {
    name: 'Elevaciones laterales sentado con mancuernas',
    fixed: ['hip'],
    poses: lateralRaise.poses.map((p) => ({ ...p, ...seatedFront })),
    gear: [{ kind: 'path', points: [[96, 128], [144, 128]], width: 7 }, { kind: 'path', points: [[100, 128], [100, 178]] }, { kind: 'path', points: [[140, 128], [140, 178]] }, { kind: 'dumbbells' }],
    cues: ['Sentado, sin balancear el tronco.', 'Subí hasta la altura del hombro, no más.'],
  }),
  variant(lateralRaise, {
    name: 'Elevaciones laterales con banda',
    gear: [{ kind: 'path', points: ['farHand', 'farAnkle', 'nearAnkle', 'nearHand'], width: 2.5 }],
    cues: ['Pisá la banda con los dos pies.', 'Subí hasta la altura del hombro, no más.'],
  }),
  variant(oneArmRow, {
    name: 'Remo con mancuernas inclinado a dos manos',
    fixed: [...feet],
    poses: base('Remo con barra').poses,
    gear: [{ kind: 'dumbbells' }],
    cues: ['Espalda neutra y tronco quieto a 45°.', 'Llevá los codos hacia la cadera.'],
  }),
  variant(stepUp, {
    name: 'Step-up al cajón con mancuernas (rodilla a 90°)',
    aliases: ['Step-Up pesado (sin salto)'],
    gear: [...stepUp.gear, { kind: 'dumbbells' }],
    cues: stepUp.cues.slice(0, 2),
  }),
  variant(stepUp, {
    name: 'Step-up a un banco con mancuernas',
    gear: [{ kind: 'bench', from: [133, 151], to: [189, 151] }, { kind: 'dumbbells' }],
    cues: ['Todo el pie arriba del banco.', 'La rodilla sigue la punta del pie.'],
  }),
  variant(hammer, {
    name: 'Curl martillo con banda',
    gear: [{ kind: 'path', points: ['nearAnkle', 'nearHand'], width: 2.5, front: true }],
    cues: ['Pisá la banda; palmas mirándose.', 'Codos quietos, sin balanceo.'],
  }),
  variant(seatedCalf, {
    name: 'Calf raise sentado con mancuerna sobre la rodilla',
    gear: [...calfSeat, { kind: 'dumbbells', only: 'near' }],
    cues: ['Mancuerna apoyada sobre la rodilla.', 'Subí alto y bajá lento.'],
  }),
  variant(seatedCalf, {
    name: 'Calf raise sentado a dos piernas sin peso',
    gear: calfSeat,
    cues: ['Sin peso y con las dos piernas.', 'Subí alto y bajá lento.'],
  }),
  variant(bike, {
    name: 'Bici suave',
    // more upright and with slow pedaling, so that it does not read as a sprint
    poses: bike.poses.map((p) => ({ ...p, torso: 30 })),
    phases: pedalling(0.4, 'Pedaleá suave y parejo'),
    cues: ['Ritmo cómodo: tenés que poder hablar.', 'Asiento alto: rodilla apenas flexionada abajo.', 'Hombros y manos sueltos.'],
  }),
  variant(bike, {
    name: 'Sprint en bici de 6 seg',
    phases: pedalling(0.15, '6 segundos a fondo'),
    cues: ['Sentado: potencia sin un solo impacto.', '6 segundos a fondo, después aflojá.'],
  }),
  variant(bike, {
    name: 'Sprints en bici fija o de spinning',
    cues: ['Sentado: potencia sin un solo impacto.', '8 segundos a fondo y 52 suaves.'],
  }),
]

/* Elliptical: the feet draw an oval without leaving the pedals and the hands follow along on the levers. */
const STRIDES = 8
function ellipticalPose(i: number): Pose {
  const angle = (2 * Math.PI * i) / STRIDES
  const foot = (a: number) => ({ to: [116 + 24 * Math.cos(a), 158 + 9 * Math.sin(a)] as [number, number], bend: -1 as const })
  const hand = (a: number) => ({ to: [142 - 12 * Math.cos(a), 78] as [number, number], bend: 1 as const })
  return { anchor: [112, 97], torso: 5, leg: foot(angle), farLeg: foot(angle + Math.PI), arm: hand(angle), farArm: hand(angle + Math.PI) }
}
const gliding = (seconds: number, text: string): Phase[] =>
  Array.from({ length: STRIDES }, (_, i) => ({ to: (i + 1) % STRIDES, seconds, text, linear: true }))
const pedal = (side: 'near' | 'far'): Gear[] => [
  { kind: 'path', points: [[66, 158], { at: `${side}Ankle`, dy: 6 }], width: 3, tone: side === 'far' ? 'floor' : 'gear' },
  { kind: 'path', points: [{ at: `${side}Ankle`, dx: -8, dy: 5 }, { at: `${side}Ankle`, dx: 16, dy: 5 }], width: 5, front: side === 'near' },
]
const elliptical: BodyFigure = {
  name: 'Elíptica suave',
  aliases: [],
  view: 'side',
  scale: 0.85,
  anchor: 'hip',
  fixed: ['hip'],
  poses: Array.from({ length: STRIDES }, (_, i) => ellipticalPose(i)),
  phases: gliding(0.2, 'Deslizá suave y parejo'),
  still: 1,
  gear: [
    { kind: 'path', points: [[50, 178], [190, 178]], width: 4 },
    { kind: 'disc', at: [66, 158], r: 19, width: 4 },
    { kind: 'path', points: [[172, 178], [180, 50], [166, 44]], width: 4 },
    { kind: 'path', points: [[170, 160], 'farHand'], width: 3, tone: 'floor' },
    ...pedal('far'),
    { kind: 'path', points: [[170, 160], 'nearHand'], width: 3 },
    ...pedal('near'),
  ],
  zone: { joint: 'nearKnee' },
  cues: ['Sin impacto: los pies no se despegan de los pedales.', 'Ritmo cómodo, pudiendo hablar.', 'Tronco derecho, sin colgarte de las manijas.'],
}

/* Row with the chest supported on an incline bench. */
const chestOn: Pose = { anchor: [96, 118], torso: 50, neck: 62, leg: { to: [37, 170], bend: -1 }, foot: 128, arm: { rel: [1, 53.5], bend: 1 } }
const inclineRow: BodyFigure = {
  name: 'Remo con mancuerna apoyado en un banco inclinado',
  aliases: [],
  view: 'side',
  anchor: 'hip',
  fixed: ['hip', 'shoulder', ...feet],
  poses: [chestOn, { ...chestOn, arm: { rel: [-16, 22], bend: 1 } }],
  phases: reps(1, 0.4, 2, ['Codos hacia la cadera', 'Apretá la espalda', 'Bajá en 2 segundos']),
  still: 1,
  gear: [
    { kind: 'path', points: [[95, 130], [140, 92]], width: 7 },
    { kind: 'path', points: [[104, 123], [104, 178]] },
    { kind: 'path', points: [[132, 99], [160, 178]] },
    { kind: 'dumbbells' },
  ],
  zone: lower,
  cues: ['El pecho no se despega del banco.', 'Llevá el codo hacia la cadera.', 'Bajá hasta estirar el brazo.'],
}

/* Reverse lunge: the front foot does not move. */
const lungeTop: Pose = { anchor: [132, 176], torso: 2, leg: [1, -2], farLeg: { to: [131, 176], bend: -1 }, arm: [180, 180], farArm: [186, 184] }
const lungeStep: Pose = { ...lungeTop, torso: 6, leg: [3, -42], farLeg: { to: [88, 164], bend: -1 }, farFoot: 112 }
const lungeBottom: Pose = { ...lungeTop, torso: 9, leg: [4, -82], farLeg: { to: [56, 165], bend: -1 }, farFoot: 122 }
const reverseLunge: BodyFigure = {
  name: 'Estocada reversa con mancuernas',
  aliases: [],
  view: 'side',
  anchor: 'nearAnkle',
  fixed: ['nearAnkle'],
  poses: [lungeTop, lungeStep, lungeBottom],
  phases: [
    { to: 1, seconds: 0.8, text: 'Paso largo hacia atrás', linear: true },
    { to: 2, seconds: 0.8, text: 'Bajá la rodilla casi al piso', linear: true },
    { to: 2, seconds: 0.6, text: 'Bajá la rodilla casi al piso' },
    { to: 1, seconds: 0.6, text: 'Empujá con la de adelante', linear: true },
    { to: 0, seconds: 0.6, text: 'Empujá con la de adelante', linear: true },
    { to: 0, seconds: 0.6, text: 'Alterná las piernas' },
  ],
  still: 2,
  gear: [{ kind: 'dumbbells' }],
  zone: { joint: 'nearKnee' },
  cues: ['El pie de adelante entero apoyado.', 'La rodilla de adelante sigue la punta del pie.', 'Bajá controlado, sin golpear la rodilla de atrás.'],
}

/* Dips with the torso leaning, from the side: at the bottom the shoulder is level with the elbow. */
const dipLegs = { leg: [104, 14] as [number, number], foot: 275 }
const leanDip: BodyFigure = {
  name: 'Fondos en paralelas con tronco inclinado',
  aliases: [],
  view: 'side',
  anchor: 'nearHand',
  fixed: ['nearHand', 'farHand'],
  poses: [
    { anchor: [118, 112], torso: 24, arm: [180, 180], ...dipLegs },
    { anchor: [118, 112], torso: 46, neck: 40, arm: [270, 150], ...dipLegs },
  ],
  phases: reps(3, 0.4, 0.9, ['Bajá en 3 segundos', 'Hombro a la altura del codo', 'Empujá hasta estirar']),
  still: 1,
  // the two parallel bars: the far one dimmed and offset, so that it does not read as a chair
  gear: [
    { kind: 'path', points: [[62, 106], [172, 106]], width: 5, tone: 'floor' },
    { kind: 'path', points: [[68, 106], [68, 178]], tone: 'floor' },
    { kind: 'path', points: [[166, 106], [166, 178]], tone: 'floor' },
    { kind: 'path', points: [[72, 114], [184, 114]], width: 6 },
    { kind: 'path', points: [[178, 114], [178, 178]] },
    { kind: 'path', points: [[78, 114], [78, 178]] },
  ],
  zone: { joint: 'nearShoulder' },
  cues: ['Inclinate hacia adelante: trabaja más el pecho.', 'Bajá hasta que el hombro quede a la altura del codo, no más.', 'Sin balanceo.'],
}

/* Good mornings: the barbell on the back and the hips back, with a long back. */
const morningTop: Pose = { anchor: [112, 176], torso: 4, leg: [2, -4], arm: { rel: [9, 5], bend: 1 } }
const morningLow: Pose = { anchor: [112, 176], torso: 74, leg: [6, -28], arm: { rel: [-2, 10], bend: 1 } }
const goodMorning: BodyFigure = {
  name: 'Buenos días con barra liviana',
  aliases: [],
  view: 'side',
  anchor: 'nearAnkle',
  fixed: [...feet],
  poses: [morningTop, morningLow],
  phases: reps(3, 0.5, 1.5, ['Cadera atrás en 3 segundos', 'Espalda larga', 'Subí apretando el glúteo']),
  still: 1,
  gear: [{ kind: 'bar', at: 'shoulders', radius: 9, offset: [-2, -3] }],
  zone: lower,
  cues: ['Barra liviana, apoyada en la espalda alta.', 'Espalda larga: si se redondea, frená ahí.', 'Rodillas apenas flexionadas.'],
}

/* The mobility goblet squat: goes lower than the others and stays there. */
const deepGoblet = variant(base('Back Squat'), {
  name: 'Sentadilla goblet profunda en pausa de 5 seg',
  poses: [
    { ...base('Back Squat').poses[0], arm: { rel: [13, 15], bend: 1 } },
    { anchor: [112, 176], torso: 22, leg: [36, -116], arm: { rel: [15, 15], bend: 1 } },
  ],
  phases: reps(3, 5, 2, ['Bajá controlado', 'Quedate 5 segundos abajo', 'Subí']),
  gear: upright(),
  cues: ['Bajá todo lo que puedas sin despegar los talones.', 'Los codos empujan suave las rodillas hacia afuera.', 'Pecho alto, sin dolor.'],
})

/* The bike for accelerations, with three rising bars. */
const rising: Gear[] = [[30, 40], [42, 28], [54, 16]].map(([x, top]) => ({ kind: 'path', points: [[x, 58], [x, top]], width: 7 }))
const bikeSurges = variant(bike, {
  name: 'Aceleraciones progresivas en bici',
  phases: [...pedalling(0.6, 'Arrancá suave'), ...pedalling(0.42, 'Más rápido'), ...pedalling(0.26, 'Casi a fondo'), ...pedalling(0.6, 'Aflojá')],
  gear: [...bike.gear, ...rising],
  cues: ['Subí el ritmo de a poco, sin arrancar a fondo.', 'La cadera quieta en el asiento.', 'Recuperá pedaleando suave.'],
})
const bikeEasy = variant(bike, {
  name: 'Bici muy suave',
  poses: bike.poses.map((p) => ({ ...p, torso: 24 })),
  phases: pedalling(0.6, 'Girá las piernas sin fuerza'),
  cues: ['Casi sin resistencia.', 'Asiento alto y hombros sueltos.'],
})

/* Kickstand: the back foot barely touches with the toes, for balance. */
const toeBack = { farLeg: { to: [90, 167] as [number, number], bend: -1 as const }, farFoot: 140, arm: [180, 180] as [number, number] }
const kickstand: BodyFigure = {
  name: 'Peso muerto con apoyo de los dedos del otro pie (kickstand), sin carga',
  aliases: [],
  view: 'side',
  anchor: 'nearAnkle',
  fixed: ['nearAnkle', 'farAnkle'],
  poses: [{ anchor: [118, 176], torso: 3, leg: [3, -6], ...toeBack }, { anchor: [118, 176], torso: 70, leg: [8, -28], ...toeBack }],
  phases: reps(3, 0.6, 1.2, ['Cadera atrás en 3 segundos', 'El peso, en la pierna de adelante', 'Volvé apretando el glúteo']),
  still: 1,
  gear: [],
  zone: lower,
  cues: ['El pie de atrás solo toca con los dedos.', 'Espalda neutra; la cadera no se abre.', 'Hacé los dos lados.'],
}

/* Rack pull: the barbell starts from the blocks, just below the knee. */
const rackPull = variant(base('Peso muerto convencional'), {
  name: 'Peso muerto desde bloques (rack pull)',
  ...barPath(standing(110), { ...standing(110), torso: 53, leg: [12, -55] }, [2, 0.7, 1], ['Bajá hasta los bloques', 'Apoyá la barra, espalda neutra', 'Empujá y cerrá la cadera']),
  gear: [
    { kind: 'box', x: 101, y: 163, width: 44 },
    { kind: 'path', points: [[101, 170], [145, 170]], width: 2 },
    { kind: 'bar', at: 'hands', radius: 26 },
  ],
  cues: ['La barra arranca desde los bloques, a la altura de la rodilla.', 'Espalda neutra antes de tirar.', 'Barra pegada a las piernas.'],
})
const lightRdl = variant(base('Peso muerto rumano'), {
  name: 'Peso muerto rumano (RDL), liviano',
  gear: [{ kind: 'bar', at: 'hands', radius: 11 }],
  cues: ['Peso liviano: buscá sentir los isquios.', 'Cadera atrás con la espalda neutra.', 'Rodillas apenas flexionadas.'],
})

/* Dips with the hands behind on a bench and the weight on the thighs. */
const benchDipAt = (anchor: [number, number], torso: number, arm: [number, number]): Pose => ({
  anchor, torso, leg: { to: [166, 175], bend: -1 }, foot: 20, arm,
})
const benchDip: BodyFigure = {
  name: 'Fondos en banco con disco sobre las piernas',
  aliases: [],
  view: 'side',
  anchor: 'nearHand',
  fixed: ['nearHand', 'nearAnkle'],
  poses: [benchDipAt([88, 140], -8, [180, 180]), benchDipAt([88, 140], -8, [270, 150])],
  phases: reps(2, 0.4, 1, ['Bajá en 2 segundos', 'Hombro a la altura del codo', 'Empujá hasta estirar']),
  still: 1,
  gear: [
    { kind: 'bench', from: [52, 140], to: [90, 140] },
    // the plate, lying on the thigh and seen edge-on
    { kind: 'path', points: [{ at: 'hip', toward: 'nearKnee', along: 0.4, dy: -7 }, { at: 'hip', toward: 'nearKnee', along: 0.85, dy: -7 }], width: 9, front: true },
  ],
  zone: { joint: 'nearShoulder' },
  cues: ['No bajes el hombro por debajo del codo.', 'La espalda pasa cerca del banco.', 'Codos hacia atrás, sin abrirlos.'],
}

/* Seated press with back support: the arms do the same as when standing. */
const seatedPress = variant(base('Press militar'), {
  name: 'Press militar con mancuernas sentado',
  aliases: ['Press militar mancuernas sentado'],
  anchor: 'hip',
  fixed: ['hip', ...feet],
  poses: base('Press militar').poses.map((p) => ({ ...p, anchor: [106, 134], torso: p.torso - 2, leg: [0, -90] })),
  gear: [
    { kind: 'bench', from: [88, 140], to: [128, 140] },
    { kind: 'path', points: [[95, 140], [93, 96]], width: 7 },
    { kind: 'dumbbells' },
  ],
  cues: ['Espalda apoyada en el respaldo.', 'No arquees la espalda baja.', 'Subí sin trabar los codos.'],
})

/* Seated curl on an incline bench, one arm at a time. */
const reclined = { anchor: [112, 134] as [number, number], torso: -28, neck: -20, leg: { to: [156, 174] as [number, number], bend: -1 as const } }
const inclineArms = (near: number, far: number): Pose => ({ ...reclined, arm: [180, near], farArm: [180, far] })
const inclineCurl: BodyFigure = {
  name: 'Curl alterno sentado en banco inclinado',
  aliases: [],
  view: 'side',
  anchor: 'hip',
  fixed: ['hip', 'shoulder', 'nearElbow', 'farElbow', ...feet],
  poses: [inclineArms(178, 178), inclineArms(32, 178), inclineArms(178, 32)],
  phases: [
    { to: 1, seconds: 1.2, text: 'Subí un brazo' },
    { to: 1, seconds: 0.3, text: 'Girá la palma hacia arriba' },
    { to: 0, seconds: 2, text: 'Bajá en 2 segundos' },
    { to: 2, seconds: 1.2, text: 'Ahora el otro' },
    { to: 2, seconds: 0.3, text: 'Girá la palma hacia arriba' },
    { to: 0, seconds: 2, text: 'Bajá en 2 segundos' },
  ],
  still: 1,
  gear: [
    { kind: 'path', points: [[104, 142], [76, 88]], width: 7 },
    { kind: 'bench', from: [104, 142], to: [134, 142] },
    { kind: 'dumbbells' },
  ],
  zone: { joint: 'nearElbow' },
  cues: ['Espalda y cabeza apoyadas en el banco.', 'Codos quietos, apuntando al piso.', 'Sin impulso.'],
}

export const STRENGTH: BodyFigure[] = [
  slam, landmine, rotationalThrow, oneArmRow, lateralRaise, facePull, pullApart, externalRotation, chinUp, ringCurl,
  hammer, supinating, barCurl, pulldown, seatedJump, inclineBarbell, stepUp, bike, seatedCalf,
  ...PUSH_UPS, ...variants,
  elliptical,
  variant(elliptical, { name: 'Elíptica, 25 min', phases: gliding(0.2, '25 minutos, parejo'), cues: elliptical.cues }),
  variant(bike, {
    name: 'Bici a ritmo de charla, 25 min',
    poses: bike.poses.map((p) => ({ ...p, torso: 30 })),
    phases: pedalling(0.4, '25 minutos pudiendo charlar'),
    cues: ['Si no podés hablar de corrido, aflojá.', 'Asiento alto: rodilla apenas flexionada abajo.'],
  }),
  inclineRow, reverseLunge, leanDip, goodMorning, deepGoblet, seatedPress, inclineCurl, bikeSurges, bikeEasy, kickstand, rackPull, lightRdl, benchDip,
]
