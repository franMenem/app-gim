/* Barbell, dumbbells and plates. */
import type { Figure } from '../types'
import type { BodyFigure, Pose, Pt, Shape, SketchFigure } from '../types'
import { barCurl, lateralRaise, move, sketch } from './builders'
import { feet, front, lower, pulley, reps, standing, variant } from './common'
import { previous } from './previous'
import { arrow, FROM_ABOVE, ring, stroke } from './closeUp'

/** Face up on the bench, seen from above: `open` from 0 (dumbbells together over the chest) to 1 (spread apart). */
function fly(open: number): Shape[] {
  const arm = (side: 1 | -1) => {
    const hand: Pt = [120 + side * (8 + 82 * open), 84]
    return [
      stroke('body', 4, [120 + side * 20, 84], [120 + side * (22 + 28 * open), 92 + 4 * open], hand),
      stroke('gear', 4, [hand[0], hand[1] - 8], [hand[0], hand[1] + 8]),
      stroke('gear', 6, [hand[0] - 4, hand[1] - 8], [hand[0] + 4, hand[1] - 8]),
      stroke('gear', 6, [hand[0] - 4, hand[1] + 8], [hand[0] + 4, hand[1] + 8]),
    ]
  }
  return [
    stroke('gear', 3, [106, 34], [134, 34], [134, 152], [106, 152], [106, 34]),
    stroke('body', 6, [110, 140], [96, 164], [100, 188]), stroke('body', 6, [130, 140], [144, 164], [140, 188]),
    stroke('body', 6, [110, 140], [130, 140]),
    stroke('body', 6, [120, 140], [120, 84]),
    stroke('body', 5, [100, 84], [140, 84]),
    ...arm(-1), ...arm(1),
    ring('body', 4, [120, 58], 14, 'surface'),
  ]
}

const flies: SketchFigure = {
  name: 'Aperturas mancuernas plano',
  aliases: [],
  view: 'sketch',
  viewLabel: FROM_ABOVE,
  poses: [fly(0), fly(1)],
  phases: reps(3, 0.5, 1.5, ['Abrí en 3 segundos', 'Sentí el pecho', 'Juntá arriba']),
  still: 1,
  cues: ['Codos apenas flexionados todo el recorrido.', 'Abrí hasta la altura del pecho, sin dolor en el hombro.', 'Escápulas juntas contra el banco.'],
}

/* From the side you see the leaning torso; from the front, the elbows opening out to the sides. */
function barFly(open: number): Shape[] {
  const at = (from: Pt, to: Pt): Pt => [from[0] + (to[0] - from[0]) * open, from[1] + (to[1] - from[1]) * open]
  const hand = at([86, 128], [88, 92])
  const elbow = (side: 1 | -1): Pt => {
    const [x, y] = at([200, 112], [232, 84])
    return [180 + side * (x - 180), y]
  }
  const barY = 138 - 44 * open
  return [
    stroke('floor', 2, [6, 182], [234, 182]),
    stroke('floor', 2, [116, 36], [116, 176]),
    stroke('body', 6, [42, 100], [58, 138], [46, 180], [62, 180]),
    stroke('body', 6, [42, 100], [82, 76]),
    ring('body', 4, [98, 66], 11, 'surface'),
    stroke('body', 4, [82, 76], at([84, 102], [76, 82]), hand),
    ring('gear', 4, hand, 10),
    stroke('far', 6, [172, 118], [168, 150], [166, 180]), stroke('far', 6, [188, 118], [192, 150], [194, 180]),
    stroke('body', 6, [172, 118], [188, 118]),
    stroke('body', 6, [180, 118], [180, 84]),
    stroke('body', 5, [162, 84], [198, 84]),
    stroke('body', 4, [162, 84], elbow(-1), [156, barY]), stroke('body', 4, [198, 84], elbow(1), [204, barY]),
    stroke('gear', 4, [132, barY], [228, barY]),
    stroke('gear', 6, [134, barY - 10], [134, barY + 10]), stroke('gear', 6, [226, barY - 10], [226, barY + 10]),
    ring('body', 4, [180, 68], 13, 'surface'),
  ]
}

const bentFly: SketchFigure = {
  name: 'Bent Over Reverse Fly (barra liviana o sin discos)',
  aliases: [],
  view: 'sketch',
  viewLabel: 'De costado y de frente',
  poses: [barFly(0), barFly(1)],
  phases: reps(1.2, 0.5, 2.5, ['Codos abiertos, barra al pecho', 'Juntá las escápulas', 'Bajá lento']),
  still: 1,
  cues: ['Codos abiertos hacia los costados.', 'Peso muy liviano.', 'Espalda neutra y tronco quieto.'],
}

/* Suitcase carry: walking upright with the dumbbell on one side only. */
const walk = previous('Caminata suave')

const carry = variant(walk, {
  name: 'Caminata de maleta con una mancuerna pesada',
  poses: walk.poses.map((p) => ({ ...(p as Pose), torso: 0, neck: 0, arm: [180, 180] })),
  phases: walk.phases.map((p) => ({ ...p, text: 'Caminá derecho, sin inclinarte' })),
  gear: [{ kind: 'dumbbells', only: 'near' }],
  cues: ['No te inclines hacia el lado del peso ni al contrario.', 'Hombro abajo y abdomen firme.', 'Hacé los dos lados.'],
})

const zCurl = variant(barCurl, {
  name: 'Curl barra Z',
  gear: [{ kind: 'bar', at: 'hands', radius: 11 }],
  cues: ['Agarrá la barra Z en las curvas, con las palmas hacia arriba.', 'Codos quietos y pegados.', 'Sin balancear el tronco.'],
})

const concentrationSit = { anchor: [96, 134] as Pt, torso: 34, leg: [0, -90] as [number, number], farArm: { to: [136, 132] as Pt, bend: 1 as const } }

const concentration = move(
  'Curl concentrado banco',
  { ...concentrationSit, arm: [178, 158] },
  { ...concentrationSit, arm: [178, 22] },
  [1.2, 0.6, 2.5], ['Subí sin mover el codo', 'Apretá arriba', 'Bajá controlado'],
  [{ kind: 'bench', from: [76, 140], to: [110, 140] }, { kind: 'dumbbells', only: 'near' }],
  ['Codo apoyado en la cara interna del muslo.', 'Solo se mueve el antebrazo.', 'Bajá hasta casi estirar.'],
  { anchor: 'hip', fixed: ['hip', 'shoulder', 'nearElbow', ...feet], zone: { joint: 'nearElbow' } },
)

const crossBody = (near: [number, number], far: [number, number]): Pose => front(near, { farArm: far })

const down: [number, number] = [176, 178]

const downFar: [number, number] = [184, 182]

const crossCurl: BodyFigure = {
  name: 'Curl cruzado con mancuernas (cross-body)',
  aliases: [],
  view: 'front',
  anchor: 'hip',
  fixed: [...feet],
  poses: [crossBody(down, downFar), crossBody([184, 322], downFar), crossBody(down, [176, 38])],
  phases: [
    { to: 1, seconds: 1.2, text: 'Subí hacia el hombro contrario' },
    { to: 1, seconds: 0.4, text: 'Apretá' },
    { to: 0, seconds: 2, text: 'Bajá controlado' },
    { to: 2, seconds: 1.2, text: 'Ahora el otro' },
    { to: 2, seconds: 0.4, text: 'Apretá' },
    { to: 0, seconds: 2, text: 'Bajá controlado' },
  ],
  still: 1,
  gear: [{ kind: 'dumbbells' }],
  zone: { joint: 'nearElbow' },
  cues: ['La mancuerna va cruzada, hacia el hombro contrario.', 'Palma mirando al cuerpo.', 'Codo quieto y sin balanceo.'],
}

const alternate = previous('Curl alterno sentado en banco inclinado')

const inclineBoth = variant(alternate, {
  name: 'Curl inclinado mancuernas',
  aliases: ['Curl de bíceps con mancuernas en banco inclinado'],
  poses: [alternate.poses[0], { ...alternate.poses[0], arm: [180, 32], farArm: [180, 32] }],
  phases: reps(1.5, 0.4, 3, ['Subí los dos', 'Palmas hacia arriba', 'Bajá en 3 segundos']),
  cues: ['Espalda y cabeza apoyadas en el banco.', 'Codos quietos, apuntando al piso.', 'Estirá del todo abajo, sin balanceo.'],
})

/* Single-arm clean & press: from the floor to the shoulder and up. */
const cleanFloor: Pose = { anchor: [104, 176], torso: 58, leg: [22, -66], arm: { rel: [6, 52], bend: 1 }, farArm: [182, 176] }

const cleanRack: Pose = { anchor: [104, 176], torso: 0, neck: -10, leg: [2, -4], arm: { rel: [13, -5], bend: 1 }, farArm: [184, 178] }

const cleanPress: BodyFigure = {
  name: 'DB Clean & Press',
  aliases: [],
  view: 'side',
  scale: 0.82,
  anchor: 'nearAnkle',
  fixed: [...feet],
  poses: [cleanFloor, cleanRack, { ...cleanRack, neck: 16, arm: { rel: [2, -53.6], bend: 1 } }],
  phases: [
    { to: 1, seconds: 0.6, text: 'Extendé y llevala al hombro' },
    { to: 1, seconds: 0.4, text: 'Frená en el hombro' },
    { to: 2, seconds: 0.6, text: 'Empujá arriba' },
    { to: 2, seconds: 0.5, text: 'Brazo estirado' },
    { to: 1, seconds: 1, text: 'Bajá al hombro' },
    { to: 0, seconds: 1.2, text: 'Volvé con la cadera atrás' },
  ],
  still: 2,
  gear: [{ kind: 'dumbbells', only: 'near' }],
  zone: lower,
  cues: ['Espalda neutra al agacharte.', 'La mancuerna sube pegada al cuerpo.', 'Sin impacto: los pies no se despegan.'],
}

const overheadStand = { anchor: [108, 176] as Pt, torso: 1, neck: 14, leg: [2, -4] as [number, number], farArm: [184, 176] as [number, number] }

export const overheadDumbbell = move(
  'Extensión tríceps overhead mancuerna',
  { ...overheadStand, arm: [-14, -6] },
  { ...overheadStand, arm: [-14, -158] },
  [2.5, 0.3, 1.5], ['Bajá por detrás de la cabeza', 'Codo quieto', 'Estirá el brazo'],
  [{ kind: 'dumbbells', only: 'near' }],
  ['El codo apunta al techo y no se mueve.', 'Abdomen firme: no arquees la espalda.', 'Un brazo por vez.'],
  { scale: 0.82, fixed: [...feet, 'nearElbow'], zone: { joint: 'nearElbow' } },
)

const floorLying = { anchor: [132, 171] as Pt, torso: -90, neck: -90, leg: { to: [166, 176] as Pt, bend: -1 as const } }

const floorPress = move(
  'Floor Press con barra (en piso)',
  { ...floorLying, arm: [2, -2] },
  { ...floorLying, arm: [94, 2] },
  [2, 0.6, 1], ['Bajá hasta apoyar los codos', 'Frená en el piso', 'Empujá'],
  [{ kind: 'bar', at: 'hands', radius: 19 }],
  ['Codos a unos 45° del cuerpo.', 'Apoyá los codos suave, sin rebotar.', 'Espalda y pies apoyados.'],
  { anchor: 'hip', fixed: ['hip', 'shoulder', ...feet], zone: { joint: 'shoulder' } },
)

const bridge = previous('Puente de glúteo')

const barBridge = variant(bridge, {
  name: 'Glute Bridge con barra (piso)',
  aliases: ['Glute Bridge con barra en el piso'],
  gear: [{ kind: 'bar', at: 'hips', radius: 13, offset: [0, -7] }],
  cues: ['Barra sobre la cadera, con algo blando en el medio.', 'Empujá con los talones y apretá el glúteo.', 'No arquees la espalda baja.'],
})

const kickStand = { anchor: [96, 176] as Pt, torso: 72, neck: 78, leg: [14, -42] as [number, number], farArm: { rel: [10, 50] as Pt, bend: 1 as const } }

const kickback = move(
  'Kickback mancuerna',
  { ...kickStand, arm: [262, 180] },
  { ...kickStand, arm: [262, 266] },
  [1, 0.8, 2], ['Estirá el brazo atrás', 'Apretá el tríceps', 'Volvé despacio'],
  [{ kind: 'dumbbells', only: 'near' }],
  ['El codo queda arriba, pegado al costado.', 'Solo se mueve el antebrazo.', 'Espalda larga.'],
  { fixed: [...feet, 'nearElbow'], zone: { joint: 'nearElbow' } },
)

/* From the side you see the leaning torso; from the front, how the arms open. */
function birdsPose(open: number): Shape[] {
  const at = (from: Pt, to: Pt): Pt => [from[0] + (to[0] - from[0]) * open, from[1] + (to[1] - from[1]) * open]
  const elbow = at([89, 118], [85, 95])
  const hand = at([92, 144], [95, 101])
  const arm = (side: 1 | -1): Shape[] => {
    const flip = ([x, y]: Pt): Pt => [180 + side * (x - 180), y]
    const h = flip(at([192, 146], [228, 94]))
    return [
      stroke('body', 4, flip([200, 92]), flip(at([201, 120], [214, 97])), h),
      stroke('gear', 4, [h[0] - 7, h[1]], [h[0] + 7, h[1]]),
      stroke('gear', 7, [h[0] - 7, h[1] - 4], [h[0] - 7, h[1] + 4]), stroke('gear', 7, [h[0] + 7, h[1] - 4], [h[0] + 7, h[1] + 4]),
    ]
  }
  return [
    stroke('floor', 2, [6, 182], [234, 182]),
    stroke('floor', 2, [124, 40], [124, 176]),
    stroke('gear', 7, [40, 156], [90, 106]), stroke('gear', 3, [46, 150], [46, 180]), stroke('gear', 3, [84, 112], [84, 180]),
    stroke('body', 6, [50, 130], [34, 154], [30, 178], [44, 180]),
    stroke('body', 6, [50, 130], [86, 94]),
    ring('body', 4, [101, 79], 11, 'surface'),
    stroke('body', 4, [86, 94], elbow, hand),
    ring('gear', 4, hand, 6, 'tone'),
    stroke('gear', 3, [168, 96], [192, 96], [192, 152], [168, 152], [168, 96]), stroke('gear', 3, [180, 152], [180, 180]),
    stroke('far', 6, [172, 130], [166, 180]), stroke('far', 6, [188, 130], [194, 180]),
    stroke('body', 6, [172, 130], [188, 130]),
    stroke('body', 6, [180, 130], [180, 92]),
    stroke('body', 5, [160, 92], [200, 92]),
    ...arm(1), ...arm(-1),
    ring('body', 4, [180, 72], 13, 'surface'),
  ]
}

const SIDE_AND_FRONT = 'De costado y de frente'

const birds = sketch('Pájaros con mancuernas inclinado sobre un banco', [birdsPose(0), birdsPose(1)],
  reps(1.5, 0.8, 2.5, ['Abrí los brazos', 'Juntá las escápulas', 'Bajá lento']),
  ['Pecho apoyado en el banco.', 'Codos apenas flexionados, sin encoger los hombros.', 'Mancuernas livianas.'], SIDE_AND_FRONT)

const benchPress = previous('Press banca con barra')

const lyingFlat = benchPress.poses[0]

const skullCrusher = move(
  'Press francés barra Z',
  { ...lyingFlat, arm: [-8, -8] },
  { ...lyingFlat, arm: [-8, -118] },
  [2.5, 0.3, 1.5], ['Bajá hacia la frente', 'Codos quietos', 'Estirá los brazos'],
  [benchPress.gear[0], { kind: 'bar', at: 'hands', radius: 9 }],
  ['Los codos apuntan al techo y no se abren.', 'Bajá controlado: la barra pasa cerca de la frente.', 'Peso moderado.'],
  { anchor: 'hip', fixed: ['hip', 'shoulder', 'nearElbow', ...feet], zone: { joint: 'nearElbow' } },
)

const pullStand = { ...standing(92), torso: 20, leg: [10, -22] as [number, number] }

const pullover = move(
  'Pullover polea',
  { ...pullStand, arm: [62, 62] },
  { ...pullStand, arm: [182, 182] },
  [1, 0.6, 2.5], ['Bajá con los brazos largos', 'Apretá la espalda', 'Subí estirando'],
  [...pulley([180, 12], 'nearHand', 196), { kind: 'disc', at: 'nearHand', r: 5, solid: true, front: true }],
  ['Codos casi estirados y fijos.', 'El movimiento sale de los hombros.', 'No arquees la espalda baja.'],
  { zone: { joint: 'shoulder' } },
)

const pushRack: Pose = { anchor: [108, 176], torso: 1, neck: -12, leg: [2, -4], arm: { rel: [13, -5], bend: 1 }, farArm: [184, 178] }

const pushPress: BodyFigure = {
  name: 'Push press con mancuerna a un brazo',
  aliases: [],
  view: 'side',
  scale: 0.82,
  anchor: 'nearAnkle',
  fixed: [...feet],
  poses: [pushRack, { ...pushRack, torso: 3, leg: [16, -34] }, { ...pushRack, torso: 2, neck: 16, arm: { rel: [2, -53.6], bend: 1 } }],
  phases: [
    { to: 1, seconds: 0.5, text: 'Impulso chico de piernas' },
    { to: 2, seconds: 0.45, text: 'Empujá arriba' },
    { to: 2, seconds: 0.5, text: 'Brazo estirado' },
    { to: 0, seconds: 1.3, text: 'Bajá controlado al hombro' },
    { to: 0, seconds: 0.4, text: 'Bajá controlado al hombro' },
  ],
  still: 2,
  gear: [{ kind: 'dumbbells', only: 'near' }],
  zone: lower,
  cues: ['Impulso chico de piernas, sin despegar los pies.', 'Abdomen apretado: no arquees la espalda.', 'Hacé los dos lados.'],
}

const uprightRow: BodyFigure = {
  ...lateralRaise,
  name: 'Upright Row mancuernas',
  poses: [front([182, 188]), front([78, 258])],
  phases: reps(1.2, 0.5, 2.5, ['Subí los codos', 'Hasta el pecho', 'Bajá controlado']),
  cues: ['Los codos van por delante de las manos y no pasan de los hombros.', 'Mancuernas cerca del cuerpo.', 'Si molesta el hombro, subí menos.'],
}

const uprightBar = variant(uprightRow, {
  name: 'Upright Row (misma barra)',
  gear: [
    { kind: 'path', points: [{ at: 'farHand', dx: -18 }, { at: 'nearHand', dx: 18 }], front: true },
    { kind: 'path', points: [{ at: 'farHand', dx: -18, dy: -10 }, { at: 'farHand', dx: -18, dy: 10 }], width: 6, front: true },
    { kind: 'path', points: [{ at: 'nearHand', dx: 18, dy: -10 }, { at: 'nearHand', dx: 18, dy: 10 }], width: 6, front: true },
  ],
  cues: ['Subí hasta el pecho, no más arriba del hombro.', 'La barra cerca del cuerpo.', 'Si molesta el hombro, subí menos.'],
})

const WRIST_CLOSEUP = 'Primer plano de la muñeca'

/* Wrist: the forearm rests and only the hand moves. */
function wrist(angle: number): Shape[] {
  const rad = (angle * Math.PI) / 180
  const tip: Pt = [128 + 40 * Math.cos(rad), 100 - 40 * Math.sin(rad)]
  return [
    stroke('floor', 2, [20, 170], [224, 170]),
    stroke('gear', 6, [36, 116], [126, 116]),
    stroke('gear', 3, [56, 116], [56, 168]),
    stroke('gear', 3, [108, 116], [108, 168]),
    stroke('body', 12, [40, 100], [128, 100]),
    stroke('body', 9, [128, 100], tip),
    ring('gear', 4, tip, 14),
    ring('gear', 2, tip, 3, 'tone'),
    ring('care', 2, [128, 100], 17, undefined, '4 4'),
    arrow([200, 130], [200, 72]),
  ]
}

const wristCurl: SketchFigure = {
  name: 'Wrist Curl barra',
  aliases: [],
  view: 'sketch',
  viewLabel: WRIST_CLOSEUP,
  poses: [wrist(-50), wrist(45)],
  phases: reps(1, 0.5, 2, ['Subí solo la mano', 'Apretá', 'Bajá lento']),
  still: 1,
  cues: ['Antebrazos apoyados; solo se mueve la muñeca.', 'Peso liviano y sin dolor.'],
}

export const FREE_WEIGHTS: Figure[] = [
  flies, bentFly, carry, zCurl, concentration, crossCurl, inclineBoth, cleanPress, overheadDumbbell, floorPress, barBridge, kickback, birds, skullCrusher, pullover, pushPress, uprightBar, uprightRow, wristCurl,
]
