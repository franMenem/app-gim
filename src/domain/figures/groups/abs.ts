/* Abs and core. */
import type { Figure } from '../types'
import type { BodyFigure, Gear, Pose, Pt, Shape, SketchFigure } from '../types'
import { move, sketch } from './builders'
import { hold, legThrough, lower, reps, variant } from './common'
import { pallof } from './core'
import { previous } from './previous'
import { FROM_ABOVE, ring, stroke } from './closeUp'

/* Bicycle crunch lying down: elbow toward the opposite knee. */
type NeckArm = [number, number, number, number]

function cycleCrunch(near: [number, number], far: [number, number], arm: NeckArm, farArm: NeckArm): Pose {
  const torso = -64
  return {
    anchor: [112, 171], torso, neck: -38, curve: -8, leg: near, farLeg: far,
    arm: [torso + arm[0], torso + arm[1]], armShort: [arm[2], arm[3]],
    farArm: [torso + farArm[0], torso + farArm[1]], farArmShort: [farArm[2], farArm[3]],
  }
}

const inKnee: [number, number] = [-80, 142]

const outLeg: [number, number] = [-106, 254]

const openArm: NeckArm = [-39, -220, 0.95, 0.63]

const crossArm: NeckArm = [95, -73, 1, 1]

const bicycle: BodyFigure = {
  name: 'Bicycle Crunch lento',
  aliases: ['Bicycle Crunch'],
  view: 'side',
  anchor: 'hip',
  fixed: ['hip', 'shoulder'],
  poses: [cycleCrunch(inKnee, outLeg, openArm, crossArm), cycleCrunch(outLeg, inKnee, crossArm, openArm)],
  phases: [
    { to: 0, seconds: 0.8, text: 'Codo hacia la rodilla opuesta' },
    { to: 1, seconds: 1.6, text: 'Cambiá' },
    { to: 1, seconds: 0.8, text: 'Codo hacia la rodilla opuesta' },
    { to: 0, seconds: 1.6, text: 'Cambiá' },
  ],
  still: 0,
  gear: [],
  zone: lower,
  cues: ['Lento: girá desde las costillas.', 'No tires del cuello.', 'La lumbar queda apoyada.'],
}

const fours = { anchor: [100, 132] as Pt, torso: 77, neck: 120, leg: [90, 0] as [number, number], foot: -90, arm: [180, 180] as [number, number] }

const reachArm: [number, number] = [80, 80]

const reachLeg: [number, number] = [95, 95]

const birdDog: BodyFigure = {
  name: 'Bird Dog',
  aliases: [],
  view: 'side',
  anchor: 'hip',
  fixed: ['hip', 'shoulder'],
  poses: [
    { ...fours, farArm: fours.arm, farLeg: fours.leg },
    { ...fours, arm: reachArm, farArm: fours.arm, farLeg: reachLeg, farFoot: -105 },
    { ...fours, farArm: reachArm, leg: reachLeg, foot: -105, farLeg: fours.leg },
  ],
  phases: [
    { to: 1, seconds: 1.5, text: 'Estirá brazo y pierna opuestos' },
    { to: 1, seconds: 2, text: 'Quieto, sin rotar la cadera' },
    { to: 0, seconds: 1.2, text: 'Volvé' },
    { to: 2, seconds: 1.5, text: 'Ahora el otro lado' },
    { to: 2, seconds: 2, text: 'Quieto, sin rotar la cadera' },
    { to: 0, seconds: 1.2, text: 'Volvé' },
  ],
  still: 1,
  gear: [],
  zone: lower,
  cues: ['La cadera no rota ni se hunde.', 'Estirate largo, no alto.', 'Mirá el piso.'],
}

const copenhagen = previous('Copenhagen Plank (palanca larga, pie apoyado en banco)')

const wallCopenhagen = variant(copenhagen, {
  name: 'Copenhagen Plank (pie contra la pared)',
  aliases: ['Copenhagen Plank (en colchoneta)'],
  gear: [{ kind: 'wall', x: 197 }],
  cues: ['Apoyá el costado del pie de arriba contra la pared.', 'De hombros a pies en una línea.', 'Si cuesta, apoyá el pie en el piso.'],
})

const vSit = { anchor: [104, 134] as Pt, arm: { to: [86, 137] as Pt, bend: 1 as const } }

const benchV = move(
  'Crunch en V sentado en banco',
  { ...vSit, torso: -30, leg: [-72, -76], foot: 40 },
  { ...vSit, torso: 6, leg: [-52, -150], foot: 60 },
  [1.2, 0.5, 2], ['Rodillas al pecho', 'Apretá el abdomen', 'Extendé sin apoyar'],
  [{ kind: 'bench', from: [76, 141], to: [124, 141] }],
  ['Agarrate del borde del banco.', 'Tronco y piernas se acercan a la vez.', 'Bajá lento.'],
  { anchor: 'hip', fixed: ['hip', 'nearHand'] },
)

const deadLie = { anchor: [112, 169] as Pt, torso: -90, neck: -90 }

const up: [number, number] = [2, 2]

const table: [number, number] = [-90, 180]

const back: [number, number] = [-86, -86]

const long: [number, number] = [-95, 265]

const deadBug: BodyFigure = {
  name: 'Dead Bug (lento)',
  aliases: ['Dead Bug', 'Dead Bug (en colchoneta)'],
  view: 'side',
  anchor: 'hip',
  fixed: ['hip', 'shoulder'],
  poses: [
    { ...deadLie, arm: up, farArm: up, leg: table, farLeg: table },
    { ...deadLie, arm: back, farArm: up, leg: table, farLeg: long },
    { ...deadLie, arm: up, farArm: back, leg: long, farLeg: table },
  ],
  phases: [
    { to: 1, seconds: 2.5, text: 'Estirá brazo y pierna opuestos' },
    { to: 1, seconds: 0.5, text: 'La lumbar sigue apoyada' },
    { to: 0, seconds: 1.5, text: 'Volvé' },
    { to: 2, seconds: 2.5, text: 'Ahora el otro lado' },
    { to: 2, seconds: 0.5, text: 'La lumbar sigue apoyada' },
    { to: 0, seconds: 1.5, text: 'Volvé' },
  ],
  still: 1,
  gear: [],
  zone: lower,
  cues: ['La lumbar pegada al piso todo el tiempo.', 'Lento y soltando el aire.', 'Si se despega, estirá menos.'],
}

const stillArms: BodyFigure = {
  ...deadBug,
  name: 'Dead bug con brazos extendidos',
  aliases: [],
  poses: deadBug.poses.map((p) => ({ ...(p as Pose), arm: [2, 2], farArm: [2, 2] })),
  phases: deadBug.phases.map((p) => ({ ...p, text: p.text === 'Estirá brazo y pierna opuestos' ? 'Estirá una pierna' : p.text })),
  cues: ['Brazos estirados apuntando al techo.', 'La lumbar pegada al piso.', 'Bajá la pierna lento, sin apoyarla.'],
}

const decline = previous('Reverse Crunch en banco declinado')

const onDecline = (leg: number, foot: number): Pose => ({ anchor: [82, 131], torso: -72, neck: -74, arm: { to: [56, 122], bend: 1 }, leg: [leg, leg], foot })

const declineRaise = variant(decline, {
  name: 'Elevación de piernas acostado en banco declinado',
  poses: [onDecline(-74, 40), onDecline(-168, -40)],
  phases: reps(2, 0.5, 3, ['Subí las piernas', 'Sin despegar la lumbar', 'Bajá en 3 segundos']),
  cues: ['Agarrate fuerte de arriba del banco.', 'La lumbar no se despega al bajar.', 'Si cuesta, flexioná las rodillas.'],
})

const forearms = { anchor: [104, 92] as Pt, torso: 0, arm: [180, 90] as [number, number] }

const CHAIR: Gear[] = [
  { kind: 'path', points: [[93, 48], [93, 100]], width: 8 },
  { kind: 'path', points: [[104, 74], [136, 74]], width: 7 },
  { kind: 'path', points: [[86, 28], [86, 178]] },
  { kind: 'path', points: [[60, 178], [120, 178]] },
  { kind: 'path', points: [[86, 74], [104, 74]] },
]

const chairRaise = move(
  'Elevación de piernas apoyado en antebrazos (silla romana)',
  { ...forearms, leg: [0, 0], foot: 95 },
  { ...forearms, leg: [-90, -90], foot: 30 },
  [1.5, 0.5, 2.5], ['Subí las piernas', 'Llevá la pelvis arriba', 'Bajá lento'],
  CHAIR,
  ['Antebrazos apoyados y hombros abajo.', 'Espalda contra el respaldo, sin balanceo.', 'Si cuesta, flexioná las rodillas.'],
  { anchor: 'hip', fixed: ['hip', 'shoulder', 'nearHand', 'nearElbow'] },
)

const hangTwist = previous('Hanging Knee Raises con giro')

const onPads = (pose: Pose): Pose => ({ ...pose, arm: [172, 180], farArm: [188, 180], armShort: [1, 0.2], farArmShort: [1, 0.2] })

const chairTwist: BodyFigure = {
  ...hangTwist,
  name: 'Elevación de rodillas con giro apoyado en antebrazos (silla romana)',
  aliases: [],
  anchor: 'shoulder',
  fixed: ['nearHand', 'farHand'],
  poses: hangTwist.poses.map((p) => ({ ...onPads(p as Pose), anchor: [120, 56] })),
  gear: [
    { kind: 'path', points: [[94, 80], [94, 178]], width: 4 },
    { kind: 'path', points: [[146, 80], [146, 178]], width: 4 },
    { kind: 'disc', at: 'nearElbow', r: 5, solid: true },
    { kind: 'disc', at: 'farElbow', r: 5, solid: true },
  ],
  cues: ['Antebrazos apoyados y hombros abajo.', 'Rodillas a un costado subiendo la pelvis.', 'Sin balanceo.'],
}

/**
 * Decline bench: from the side, the knees come up to the shoulder and the pelvis lifts off; from above, to one side.
 * `out` from -1 to 1.
 */
function sideKnees(out: number): Shape[] {
  const up = Math.abs(out)
  const at = (from: Pt, to: Pt, t = up): Pt => [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t]
  const hip = at([74, 122], [62, 100])
  const knee = (dx: number): Pt => [178 + dx + 34 * out, 150 - 66 * up]
  const ankle = (dx: number): Pt => [178 + dx + 26 * out, 184 - 68 * up]
  return [
    stroke('floor', 2, [6, 192], [234, 192]),
    stroke('floor', 2, [130, 24], [130, 184]),
    stroke('gear', 7, [12, 98], [116, 146]), stroke('gear', 3, [20, 104], [20, 190]), stroke('gear', 3, [108, 145], [108, 190]),
    stroke('body', 4, [32, 98], [16, 76], [16, 93]),
    stroke('body', 6, [32, 98], at([54, 112], [46, 108]), hip),
    stroke('body', 6, hip, at([96, 132], [46, 78]), at([118, 142], [70, 66])),
    ring('body', 4, [22, 85], 11, 'surface'),
    stroke('gear', 3, [162, 20], [194, 20], [194, 160], [162, 160], [162, 20]),
    stroke('body', 4, [164, 66], [154, 40], [172, 24]), stroke('body', 4, [192, 66], [202, 40], [184, 24]),
    stroke('body', 5, [164, 66], [192, 66]),
    stroke('body', 6, [178, 66], [178, 112]),
    stroke('body', 6, [170, 112], [186, 112]),
    stroke('body', 6, [170, 112], knee(-7), ankle(-6)), stroke('body', 6, [186, 112], knee(7), ankle(6)),
    ring('body', 4, [178, 46], 13, 'surface'),
  ]
}

const declineSide = sketch('Elevación de rodillas hacia un costado acostado en banco declinado', [sideKnees(0), sideKnees(1), sideKnees(-1)], [
  { to: 1, seconds: 1.5, text: 'Rodillas a un costado' },
  { to: 1, seconds: 0.5, text: 'Apretá el oblicuo' },
  { to: 0, seconds: 1.8, text: 'Bajá lento' },
  { to: 2, seconds: 1.5, text: 'Ahora al otro lado' },
  { to: 2, seconds: 0.5, text: 'Apretá el oblicuo' },
  { to: 0, seconds: 1.8, text: 'Bajá lento' },
], ['Agarrate fuerte de arriba del banco.', 'Subí la pelvis, no solo las rodillas.', 'Sin balanceo.'], 'De costado y desde arriba')

/** Legs stretched out to one side, seen from the front. */
function sideLegs(sign: 1 | -1): Pose {
  const side = (hipX: number, drop: number) =>
    legThrough([hipX, 96.9], [hipX + sign * 27, 92 + drop], [hipX + sign * 55, 87 + drop], 0.78)
  const [near, far] = [side(125.46, 0), side(114.54, 8)]
  return { ...hangTwist.poses[0], leg: near.spec, legShort: near.short, farLeg: far.spec, farLegShort: far.short }
}

const hangLegTwist = variant(hangTwist, {
  name: 'Hanging Leg Raises con giro',
  poses: [hangTwist.poses[0], sideLegs(1), sideLegs(-1)],
  phases: hangTwist.phases.map((p) => ({ ...p, text: p.text === 'Rodillas a un costado' ? 'Piernas a un costado' : p.text })),
  cues: ['Subí las piernas estiradas hacia un costado.', 'Sin balanceo: frená antes de cada repetición.', 'Si cuesta, hacelo con las rodillas flexionadas.'],
})

const highPlankBase: Pose = { anchor: [120, 137], torso: 72, leg: { to: [40, 163], bend: -1 }, foot: 170, arm: { to: [164, 176], bend: 1 } }

const tucked: Pt = [108, 164]

const climbers: BodyFigure = {
  name: 'Mountain Climbers lentos',
  aliases: [],
  view: 'side',
  anchor: 'hip',
  fixed: ['hip', 'shoulder', 'nearHand', 'farHand'],
  poses: [highPlankBase, { ...highPlankBase, leg: { to: tucked, bend: -1 as const }, farLeg: highPlankBase.leg }, { ...highPlankBase, farLeg: { to: tucked, bend: -1 as const } }].map((p): Pose => ({ farLeg: p.leg, ...p })),
  phases: [
    { to: 1, seconds: 1.2, text: 'Rodilla al pecho' },
    { to: 0, seconds: 1.2, text: 'Volvé sin rebotar' },
    { to: 2, seconds: 1.2, text: 'Ahora la otra' },
    { to: 0, seconds: 1.2, text: 'Volvé sin rebotar' },
  ],
  still: 1,
  gear: [],
  zone: lower,
  cues: ['Manos debajo de los hombros.', 'La cadera no sube ni rota.', 'Lento, sin rebotar.'],
}

const oneFootPallof = pallof('Pallof con banda anclada, unipodal en el piso', 'one', 4, ['La banda tira de costado: no te dejes girar.', 'Rodilla de apoyo apenas flexionada.', 'Hacé los dos lados.'])

const kneelPallof = pallof('Pallof press arrodillado en media altura', 'kneel', 2, ['Glúteo de la pierna apoyada apretado.', 'No te dejes girar.', 'Hacé los dos lados.'])

const highPlank: Pose = { anchor: [120, 137], torso: 72, leg: { to: [40, 163], bend: -1 }, foot: 170, arm: [180, 180] }

const tap: [number, number] = [200, 12]

const shoulderTap: BodyFigure = {
  name: 'Plancha con toque de hombro',
  aliases: [],
  view: 'side',
  anchor: 'hip',
  fixed: ['hip', 'shoulder', 'nearToe', 'farToe'],
  poses: [{ ...highPlank, farArm: highPlank.arm }, { ...highPlank, arm: tap, farArm: highPlank.arm }, { ...highPlank, farArm: tap }],
  phases: [
    { to: 1, seconds: 1, text: 'Tocá el hombro contrario' },
    { to: 1, seconds: 0.5, text: 'Sin rotar la cadera' },
    { to: 0, seconds: 0.8, text: 'Apoyá' },
    { to: 2, seconds: 1, text: 'Ahora el otro' },
    { to: 2, seconds: 0.5, text: 'Sin rotar la cadera' },
    { to: 0, seconds: 0.8, text: 'Apoyá' },
  ],
  still: 1,
  gear: [],
  zone: lower,
  cues: ['Pies separados para no rotar.', 'La cadera quieta.', 'Manos debajo de los hombros.'],
}

const plankPose: Pose = { anchor: [34, 177], torso: 83.8, leg: [83.8, 83.8], foot: 170, arm: [180, 90] }

const plank: BodyFigure = {
  name: 'Plancha frontal',
  aliases: [],
  view: 'side',
  anchor: 'nearToe',
  fixed: ['nearToe', 'farToe'],
  poses: [plankPose],
  phases: hold(45, 'Sostené sin hundir la cintura'),
  still: 0,
  gear: [],
  zone: lower,
  cues: ['De la cabeza a los talones en una línea.', 'Codos debajo de los hombros.', 'Glúteo y abdomen apretados, respirando.'],
}

const reachPlank: Pose = { ...highPlankBase, farLeg: highPlankBase.leg, arm: [182, 178], farArm: [182, 178] }

const plankReach: BodyFigure = {
  name: 'Plank Reach',
  aliases: [],
  view: 'side',
  anchor: 'hip',
  fixed: ['hip', 'nearToe', 'farToe'],
  poses: [
    { ...reachPlank },
    { ...reachPlank, arm: [96, 92] },
    { ...reachPlank, farArm: [96, 92] },
  ],
  phases: [
    { to: 1, seconds: 1.2, text: 'Estirá un brazo adelante' },
    { to: 1, seconds: 1, text: 'Sin rotar la cadera' },
    { to: 0, seconds: 1, text: 'Apoyá' },
    { to: 2, seconds: 1.2, text: 'Ahora el otro' },
    { to: 2, seconds: 1, text: 'Sin rotar la cadera' },
    { to: 0, seconds: 1, text: 'Apoyá' },
  ],
  still: 1,
  gear: [],
  zone: lower,
  cues: ['Pies separados para no rotar.', 'La cadera quieta, mirando al piso.', 'Glúteo y abdomen apretados.'],
}

/* Sitting on the floor, seen from above: the shoulders turn and the plate goes from one side to the other. `turn` from
   -1 to 1. */
function twist(turn: number): Shape[] {
  const angle = (turn * 42 * Math.PI) / 180
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)]
  /** A point of the torso rotated around the center of the chest. `ahead` is toward the feet (up). */
  const at = (side: number, ahead: number): Pt => [120 + side * cos + ahead * sin, 128 + side * sin - ahead * cos]
  return [
    stroke('floor', 6, [111, 148], [129, 148]),
    stroke('body', 6, [110, 144], [82, 98], [104, 58]), stroke('body', 6, [130, 144], [158, 98], [136, 58]),
    stroke('body', 8, [104, 58], [101, 46]), stroke('body', 8, [136, 58], [139, 46]),
    stroke('body', 6, [110, 144], [130, 144]),
    stroke('body', 6, [120, 144], [120, 128]),
    stroke('body', 5, at(-24, 0), at(24, 0)),
    stroke('body', 4, at(-24, 0), at(-22, 26), at(-9, 46)), stroke('body', 4, at(24, 0), at(22, 26), at(9, 46)),
    ring('gear', 5, at(0, 46), 12),
    ring('gear', 2, at(0, 46), 3, 'tone'),
    ring('body', 4, at(0, -4), 13, 'surface'),
  ]
}

const russian: SketchFigure = {
  name: 'Russian Twist con disco',
  aliases: ['Russian Twist (sin peso o con disco)'],
  view: 'sketch',
  viewLabel: FROM_ABOVE,
  poses: [twist(0), twist(1), twist(-1)],
  phases: [
    { to: 1, seconds: 0.9, text: 'Girá a un lado' },
    { to: 2, seconds: 1.6, text: 'Girá al otro' },
    { to: 0, seconds: 0.9, text: 'Con control' },
  ],
  still: 1,
  cues: ['Girá el tronco, no solo los brazos.', 'Espalda larga, inclinada hacia atrás.', 'Si cuesta, apoyá los talones.'],
}

const sidePlank = previous('Side Plank')

const held = sidePlank.poses[1]

const raised: Pose = { ...held, farLeg: held.leg, leg: [-102, -102] }

const sidePlankRaise: BodyFigure = {
  ...sidePlank,
  name: 'Side Plank con elevación pierna',
  aliases: [],
  poses: [{ ...sidePlank.poses[0], farLeg: sidePlank.poses[0].leg }, { ...held, farLeg: held.leg }, raised],
  phases: [
    { to: 1, seconds: 1, text: 'Subí la cadera' },
    { to: 2, seconds: 1.2, text: 'Levantá la pierna de arriba' },
    { to: 2, seconds: 1, text: 'La cadera no baja' },
    { to: 1, seconds: 1.5, text: 'Bajá la pierna' },
    { to: 0, seconds: 1, text: 'Bajá controlado' },
  ],
  still: 2,
  cues: ['Codo justo debajo del hombro.', 'La cadera alta mientras sube la pierna.', 'Hacé los dos lados.'],
}

export const ABS: Figure[] = [
  bicycle, birdDog, wallCopenhagen, benchV, deadBug, stillArms, declineRaise, chairRaise, chairTwist, declineSide, hangLegTwist, climbers, oneFootPallof, kneelPallof, shoulderTap, plank, plankReach, russian, sidePlankRaise,
]
