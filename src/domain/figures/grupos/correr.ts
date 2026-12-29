/* Carrera y caminata, de costado. La persona se queda en el lugar y el apoyo se va hacia atrás, como en una cinta. */
import { LENGTHS } from '../kinematics'
import type { BodyFigure, Figure, Gear, Phase, Pose, Pt, Shape, SketchFigure } from '../types'
import { arrow, FROM_ABOVE, ring, stroke } from './primerplano'

/** Instantes clave de cada zancada. Los apoyos empiezan y terminan justo en uno de ellos. */
const KEYS = 20
/** Alto del tobillo con el pie apoyado. */
const ANKLE = 4

type Ground = (x: number) => number
const flat: Ground = () => 180

/** La cuesta: sube hacia donde mira la persona. */
const SLOPE = 0.25
const hill: Ground = (x) => 152 - SLOPE * (x - 120)

/** [avance del vuelo de 0 a 1, x desde la cadera, alto sobre el piso, ángulo del pie]. */
type SwingKey = [number, number, number, number]

type Gait = {
  ground: Ground
  /** Inclinación del piso en grados: el pie apoyado la sigue. */
  tilt: number
  scale: number
  /** Parte de la zancada con el pie apoyado: más de 0,5 es caminar; menos, hay un momento de vuelo. */
  stance: number
  /** Dónde apoya y dónde despega, medido desde la cadera. */
  land: number
  off: number
  swing: SwingKey[]
  /** Alto de la cadera sobre el tobillo apoyado, y cuánto sube y baja (positivo: baja a mitad del apoyo). */
  hip: number
  bob: number
  torso: number
  /** Balanceo del brazo y cuánto va doblado el codo. */
  swingArm: number
  elbow: number
  /** Ángulo del pie al tocar y al despegar. */
  strike: number
  push: number
}

const HIP_X = 120
/** Alto del talón al despegar. */
const HEEL_UP = 6

const mix = (a: number, b: number, t: number) => a + (b - a) * t

/** Dónde está un tobillo (desde la cadera y sobre el piso) a la altura `t` de la zancada, y cómo va el pie. */
function step(g: Gait, t: number): { dx: number; up: number; foot: number } {
  if (t <= g.stance + 1e-9) {
    const u = t / g.stance
    const heel = Math.max(0, (u - 0.65) / 0.35)
    const foot = u < 0.2 ? mix(g.strike, 90, u / 0.2) : mix(90, g.push, heel)
    return { dx: mix(g.land, g.off, u), up: HEEL_UP * g.scale * heel, foot }
  }
  const u = (t - g.stance) / (1 - g.stance)
  const keys: SwingKey[] = [[0, g.off, HEEL_UP * g.scale, g.push], ...g.swing, [1, g.land, 0, g.strike]]
  const i = keys.findIndex((k) => k[0] >= u - 1e-9)
  const [a, b] = [keys[Math.max(0, i - 1)], keys[Math.max(1, i)]]
  const v = (u - a[0]) / (b[0] - a[0])
  return { dx: mix(a[1], b[1], v), up: mix(a[2], b[2], v), foot: mix(a[3], b[3], v) }
}

/** La pose en el instante `t` (de 0 a 1): la pierna de acá apoya en 0 y la otra media zancada después. */
function stride(g: Gait, t: number): Pose {
  const leg = (at: number) => {
    const s = step(g, at % 1)
    const x = HIP_X + s.dx
    return { spec: { to: [x, g.ground(x) - ANKLE - s.up] as Pt, bend: -1 as const }, foot: s.foot - g.tilt }
  }
  /** El brazo va al revés que la pierna del mismo lado. */
  const arm = (at: number): [number, number] => {
    const upper = 180 + g.swingArm * Math.cos(2 * Math.PI * at)
    return [upper, upper - g.elbow]
  }
  const [near, far] = [leg(t), leg(t + 0.5)]
  return {
    anchor: [HIP_X, g.ground(HIP_X) - ANKLE - g.hip + g.bob * Math.cos(4 * Math.PI * (t - g.stance / 2))],
    torso: g.torso,
    neck: g.torso * 0.6,
    leg: near.spec,
    foot: near.foot,
    farLeg: far.spec,
    farFoot: far.foot,
    arm: arm(t),
    farArm: arm(t + 0.5),
  }
}

const strideOf = (g: Gait): Pose[] => Array.from({ length: KEYS }, (_, i) => stride(g, i / KEYS))

/** `times` zancadas seguidas con las poses que empiezan en `first`. */
const run = (first: number, seconds: number, times: number, text: string): Phase[] =>
  Array.from({ length: KEYS * times }, (_, i) => ({ to: first + ((i + 1) % KEYS), seconds: seconds / KEYS, text, linear: true }))

/* ── los pasos ── */

const walk: Gait = {
  ground: flat, tilt: 0, scale: 1, stance: 0.6, land: 21, off: -23,
  swing: [[0.25, -16, 12, 112], [0.5, 0, 9, 92], [0.8, 19, 7, 78]],
  hip: 79.5, bob: -1.8, torso: 3, swingArm: 22, elbow: 18, strike: 72, push: 125,
}
const briskWalk: Gait = {
  ...walk, land: 28, off: -32,
  swing: [[0.25, -22, 16, 118], [0.5, 2, 12, 90], [0.8, 28, 9, 74]],
  hip: 76.5, torso: 7, swingArm: 40, elbow: 90, strike: 68,
}
const jog: Gait = {
  ground: flat, tilt: 0, scale: 1, stance: 0.35, land: 13, off: -19,
  swing: [[0.2, -30, 24, 145], [0.45, -16, 34, 135], [0.65, 8, 26, 100], [0.85, 19, 14, 85]],
  hip: 77.5, bob: 3.5, torso: 8, swingArm: 32, elbow: 90, strike: 92, push: 125,
}
/** La carrera rápida: talón a la cola, rodilla arriba y brazada amplia. */
const sprint: Gait = {
  ...jog, stance: 0.3, land: 14, off: -28,
  swing: [[0.2, -36, 40, 165], [0.42, -12, 50, 140], [0.65, 22, 42, 100], [0.84, 30, 24, 80]],
  torso: 13, swingArm: 55, elbow: 92,
}

/** El mismo paso en la cuesta, con la persona más chica para que entre. */
function uphill(g: Gait, lean: number): Gait {
  const k = 0.8
  return {
    ...g, ground: hill, tilt: (Math.atan(SLOPE) * 180) / Math.PI, scale: k,
    land: g.land * k, off: g.off * k, swing: g.swing.map(([u, dx, up, foot]) => [u, dx * k, up * k, foot]),
    hip: g.hip * k - 1, bob: g.bob * k, torso: g.torso + lean,
  }
}

const HILL: Gear = { kind: 'path', points: [[14, 178], [226, hill(226)], [226, 178]], width: 3, tone: 'floor' }

/** La cinta en subida: la banda con sus rodillos, las patas y, adelante, la consola con la baranda. */
const TREADMILL: Gear[] = [
  { kind: 'path', points: [[50, hill(50) + 4], [184, hill(184) + 4]], width: 7 },
  { kind: 'disc', at: [50, hill(50) + 4], r: 5, solid: true },
  { kind: 'disc', at: [184, hill(184) + 4], r: 5, solid: true },
  { kind: 'path', points: [[60, hill(60) + 8], [60, 178]] },
  { kind: 'path', points: [[176, hill(176) + 8], [176, 178]] },
  { kind: 'path', points: [[46, 178], [196, 178]], width: 4 },
  { kind: 'path', points: [[184, hill(184) + 4], [194, 48]], width: 4 },
  { kind: 'path', points: [[186, 46], [204, 40]], width: 7 },
  { kind: 'path', points: [[192, 66], [150, 74]] },
]

type Info = { name: string; cues: string[] }

/** Una sola forma de andar, en bucle. */
function cycle({ name, cues }: Info, g: Gait, seconds: number, text: string, gear: Gear[] = [], still = 0): BodyFigure {
  return {
    name,
    aliases: [],
    view: 'side',
    ...(g.scale === 1 ? {} : { scale: g.scale }),
    anchor: 'hip',
    fixed: [],
    poses: strideOf(g),
    phases: run(0, seconds, 1, text),
    still,
    gear,
    zone: { joint: 'nearKnee' },
    cues,
  }
}

const easyJog = cycle(
  { name: 'Trote suave', cues: ['A un ritmo en el que puedas hablar.', 'Pasos cortos, pisando debajo del cuerpo.', 'Hombros sueltos.'] },
  jog, 0.72, 'Trotá suave, pasos cortos', [], 8,
)

/* Un tramo trotando y otro caminando. */
const jogWalk: BodyFigure = {
  ...easyJog,
  name: 'Trote con pausas caminando',
  poses: [...strideOf(jog), ...strideOf(walk)],
  phases: [
    ...run(0, 0.72, 4, 'Trotá suave'),
    { to: KEYS, seconds: 0.3, text: 'Pausa: seguí caminando' },
    ...run(KEYS, 1.2, 3, 'Pausa: seguí caminando'),
    { to: 0, seconds: 0.3, text: 'Volvé a trotar' },
  ],
  still: 8,
  cues: ['Caminá antes de quedarte sin aire.', 'En la pausa no te frenes: seguí caminando.', 'Volvé a trotar al mismo ritmo suave.'],
}

const stroll = cycle(
  { name: 'Caminata suave', cues: ['Paso cómodo y relajado.', 'Mirada al frente y hombros sueltos.'] },
  walk, 1.3, 'Caminá tranquilo',
)

const brisk = cycle(
  { name: 'Caminata rápida', cues: ['Paso largo y ágil, sin llegar a trotar.', 'Codos a 90°, acompañando.', 'Apoyá el talón y empujá con la punta.'] },
  briskWalk, 0.9, 'Caminá a paso rápido',
)

const treadmillSprint = cycle(
  {
    name: 'Pasadas en cinta inclinada',
    cues: ['Parejas: la última igual a la primera.', 'Para descansar, bajá la velocidad y caminá.', 'No saltes a los costados.'],
  },
  uphill(sprint, 3), 0.56, 'Pasada rápida', TREADMILL, 8,
)

const hillSprint = cycle(
  { name: 'Pasadas en subida', cues: ['Empujá el piso hacia atrás.', 'Volvé caminando.', 'Cortá si perdés velocidad.'] },
  uphill(sprint, 6), 0.56, 'Subí fuerte, rodilla arriba', [HILL], 8,
)

/* De menos a más: tres pasos cada vez más largos y rápidos. */
/** Entre el trote y la carrera rápida. */
const tempo: Gait = { ...sprint, land: 13, off: -23, swing: sprint.swing.map(([u, dx, up, foot]) => [u, dx * 0.82, up * 0.75, foot]), swingArm: 43, torso: 10 }
const gears = [uphill(jog, 4), uphill(tempo, 5), uphill(sprint, 6)]
/** Tres barras crecientes. */
const RISING: Gear[] = [[24, 8], [36, 18], [48, 28]].map(([x, h]) => ({ kind: 'path', points: [[x, 62], [x, 62 - h]], width: 6 }))

const accelerations: BodyFigure = {
  ...hillSprint,
  name: 'Aceleraciones progresivas en subida',
  poses: gears.flatMap(strideOf),
  phases: [
    ...run(0, 0.84, 2, '1. Arrancá suave'),
    { to: KEYS, seconds: 0.15, text: '2. Más rápido' },
    ...run(KEYS, 0.66, 3, '2. Más rápido'),
    { to: 2 * KEYS, seconds: 0.15, text: '3. Rápido, sin perder la forma' },
    ...run(2 * KEYS, 0.52, 4, '3. Rápido, sin perder la forma'),
    { to: 0, seconds: 0.4, text: 'Volvé caminando' },
  ],
  still: 2 * KEYS + 8,
  gear: [HILL, ...RISING],
  cues: ['De menos a más, sin salir a fondo de entrada.', 'Alargá el paso a medida que acelerás.', 'Volvé caminando.'],
}

/* ── marcha contra la pared ── */

/** Inclinación del cuerpo: de la punta del pie a la cabeza en una línea. */
const LEAN = 36
const WALL = 190
const wallHip: Pt = [112, 176 - 6 - (LENGTHS.thigh + LENGTHS.shin - 0.3) * Math.cos((LEAN * Math.PI) / 180)]
const support = { to: [wallHip[0] - (LENGTHS.thigh + LENGTHS.shin - 0.3) * Math.sin((LEAN * Math.PI) / 180), 170] as Pt, bend: -1 as const }
/** La rodilla a la altura de la cadera y el pie colgando con la punta arriba. */
const raised = { to: [wallHip[0] + 30, wallHip[1] + 39] as Pt, bend: -1 as const }

const marching = (near: 'up' | 'down', far: 'up' | 'down'): Pose => ({
  anchor: wallHip,
  torso: LEAN,
  leg: near === 'up' ? raised : support,
  foot: near === 'up' ? 78 : 122,
  farLeg: far === 'up' ? raised : support,
  farFoot: far === 'up' ? 78 : 122,
  arm: { to: [WALL - 4, 68], bend: 1 },
})

const wallMarch: BodyFigure = {
  name: 'Marcha de carrera contra la pared',
  aliases: [],
  view: 'side',
  anchor: 'hip',
  fixed: ['hip', 'shoulder', 'nearHand', 'farHand'],
  poses: [marching('up', 'down'), marching('down', 'down'), marching('down', 'up')],
  phases: [
    { to: 0, seconds: 0.8, text: 'Rodilla a la altura de la cadera' },
    { to: 1, seconds: 0.25, text: 'Cambiá' },
    { to: 2, seconds: 0.25, text: 'Cambiá' },
    { to: 2, seconds: 0.8, text: 'Punta del pie hacia arriba' },
    { to: 1, seconds: 0.25, text: 'Cambiá' },
    { to: 0, seconds: 0.25, text: 'Cambiá' },
  ],
  still: 0,
  gear: [{ kind: 'wall', x: WALL }],
  zone: { joint: 'hip' },
  cues: ['De la cabeza al pie de apoyo en una línea.', 'La cadera no se hunde ni se va para atrás.', 'El pie que sube, con la punta hacia arriba.'],
}

/* ── en llano ── */

/** Dos formas de andar, un tramo de cada una, en bucle. */
function intervals(
  { name, cues }: Info,
  [first, seconds, times, text]: [Gait, number, number, string],
  [second, otherSeconds, otherTimes, otherText]: [Gait, number, number, string],
  still: number,
): BodyFigure {
  return {
    ...easyJog,
    name,
    poses: [...strideOf(first), ...strideOf(second)],
    phases: [
      ...run(0, seconds, times, text),
      { to: KEYS, seconds: 0.3, text: otherText },
      ...run(KEYS, otherSeconds, otherTimes, otherText),
      { to: 0, seconds: 0.3, text },
    ],
    still,
    cues,
  }
}

/** El tramo alegre: zancada claramente más larga que la del trote, sin llegar al pique. */
const lively: Gait = { ...tempo, land: 18, off: -28, swing: sprint.swing.map(([u, dx, up, foot]) => [u, dx, up * 0.85, foot]), swingArm: 50, torso: 12 }

const rhythmChanges = intervals(
  { name: 'Cambios de ritmo', cues: ['Alegre no es a fondo: tenés que poder terminar parejo.', 'En el tramo alegre alargá el paso.', 'Volvé al trote sin frenarte.'] },
  [jog, 0.72, 4, '90 segundos de trote suave o caminata'],
  [lively, 0.6, 5, '30 segundos alegres'],
  KEYS + 8,
)

const fifteens = intervals(
  { name: 'Carrera intermitente 15-15', cues: ['Vivo y parejo de la primera a la última.', 'En los 15 de pausa seguí caminando, sin parar.'] },
  [lively, 0.6, 5, '15 segundos vivos'],
  [walk, 1.2, 3, '15 segundos caminando'],
  8,
)

const flatSprint = cycle(
  { name: 'Pasadas en llano', cues: ['Acelerá de a poco.', 'Frená en unos 15 metros, nunca de golpe.', 'Buscá un piso parejo.'] },
  sprint, 0.54, 'Pasada rápida', [], 8,
)

const flatAccelerations: BodyFigure = {
  ...easyJog,
  name: 'Aceleraciones progresivas en llano',
  poses: [jog, tempo, sprint].flatMap(strideOf),
  phases: accelerations.phases,
  still: accelerations.still,
  gear: RISING,
  cues: ['De menos a más, sin salir a fondo de entrada.', 'Alargá el paso a medida que acelerás.', 'Frená de a poco.'],
}

/* ── piques cortos: salida inclinada que se va enderezando ── */

/** El arranque: cadera baja, tronco echado adelante y el pie empujando bien atrás. */
const drive: Gait = {
  ...sprint, stance: 0.4, land: 2, off: -46,
  swing: [[0.25, -36, 18, 140], [0.5, -14, 24, 130], [0.7, 8, 30, 100], [0.86, 14, 16, 90]],
  hip: 69, bob: 2, torso: 48, swingArm: 60, strike: 100, push: 130,
}
const braking: Gait = { ...jog, land: 18, off: -12, torso: 2, hip: 76, swingArm: 24 }

/** Un paso intermedio entre dos formas de andar. */
const between = (a: Gait, b: Gait, k: number): Gait => ({
  ...a,
  stance: mix(a.stance, b.stance, k), land: mix(a.land, b.land, k), off: mix(a.off, b.off, k),
  swing: a.swing.map((key, i) => key.map((v, j) => mix(v, b.swing[i][j], k)) as SwingKey),
  hip: mix(a.hip, b.hip, k), bob: mix(a.bob, b.bob, k), torso: mix(a.torso, b.torso, k),
  swingArm: mix(a.swingArm, b.swingArm, k), strike: mix(a.strike, b.strike, k), push: mix(a.push, b.push, k),
})

/** Listos: un pie adelante, el otro atrás en punta y los brazos al revés. */
const ready: Pose = {
  anchor: [HIP_X, 111], torso: 44, neck: 30,
  leg: { to: [HIP_X + 8, 176], bend: -1 }, foot: 90,
  farLeg: { to: [HIP_X - 40, 169], bend: -1 }, farFoot: 128,
  arm: [222, 140], farArm: [140, 62],
}

/** Dos zancadas de salida: de `drive` a la carrera derecha. */
const LAUNCH = 2 * KEYS
const launch = Array.from({ length: LAUNCH }, (_, i) => stride(between(drive, sprint, Math.max(0, i / LAUNCH - 0.15) / 0.85), (i % KEYS) / KEYS))
/** Dónde arrancan la salida, la carrera y el frenado en la lista de poses. */
const [GO, TOP, BRAKE] = [1, 1 + LAUNCH, 1 + LAUNCH + KEYS]

const shortSprints: BodyFigure = {
  ...easyJog,
  name: 'Piques cortos en llano',
  poses: [ready, ...launch, ...strideOf(sprint), ...strideOf(braking)],
  phases: [
    { to: 0, seconds: 1, text: 'Inclinado y listo' },
    ...Array.from({ length: LAUNCH }, (_, i): Phase => ({ to: GO + i, seconds: (i === 0 ? 0.2 : 0.56 / KEYS), text: 'Empujá el piso hacia atrás', linear: true })),
    ...run(TOP, 0.54, 2, 'Enderezate de a poco'),
    { to: BRAKE, seconds: 0.15, text: 'Frená en 10 a 15 metros' },
    ...run(BRAKE, 0.6, 3, 'Frená en 10 a 15 metros'),
    { to: 0, seconds: 0.8, text: 'Volvé caminando a la salida' },
  ],
  // el primer empujón: pierna de atrás estirada y la otra rodilla yendo adelante
  still: GO + 7,
  gear: [{ kind: 'path', points: [[70, 178], [70, 170]], width: 4 }],
  cues: ['Salí inclinado y empujá hacia atrás.', 'Enderezate de a poco, no de golpe.', 'Frená en 10 a 15 metros.'],
}

/* ── pique con cambio de dirección, visto desde arriba ── */

/** El recorrido: derecho hasta el punto de giro y de ahí a 45° hacia la derecha. */
const TURN: Pt = [86, 106]
const STRAIGHT = 80
const START: Pt = [TURN[0], TURN[1] + STRAIGHT]
const DIAGONAL = Math.SQRT1_2
type Spot = { at: Pt; heading: Pt }
function path(s: number): Spot {
  if (s <= STRAIGHT) return { at: [START[0], START[1] - s], heading: [0, -1] }
  const d = s - STRAIGHT
  return { at: [TURN[0] + d * DIAGONAL, TURN[1] - d * DIAGONAL], heading: [DIAGONAL, -DIAGONAL] }
}
/** Un punto corrido desde `from`: `ahead` hacia donde se mira y `aside` hacia la derecha. */
const shift = (from: Pt, [hx, hy]: Pt, ahead: number, aside: number): Pt => [from[0] + hx * ahead - hy * aside, from[1] + hy * ahead + hx * aside]

type Print = { s: number; side: 1 | -1 }
/** Las pisadas: largas, cortas antes del giro, el pie de afuera (izquierdo) planta y sale abierto. */
const PRINTS: Print[] = [
  { s: 0, side: -1 }, { s: 0, side: 1 },
  { s: 24, side: -1 }, { s: 46, side: 1 }, { s: 60, side: -1 }, { s: 70, side: 1 }, { s: 80, side: -1 },
  { s: 100, side: 1 }, { s: 122, side: -1 }, { s: 146, side: 1 },
]
const PLANT = 6
const printAt = ({ s, side }: Print, plant = false) => {
  const { at, heading } = path(s)
  return { at: shift(at, heading, 0, side * (plant ? 20 : 11)), heading }
}

/** La persona al llegar a la pisada `i`: cada pie en su última huella. */
function runner(i: number): Shape[] {
  const last = (side: 1 | -1) => {
    let k = i
    while (PRINTS[k].side !== side) k--
    return { ...printAt(PRINTS[k], k === PLANT), s: PRINTS[k].s }
  }
  const [left, right] = [last(-1), last(1)]
  const s = (left.s + right.s) / 2
  const { at } = path(s)
  // en el giro, los hombros quedan a mitad de camino
  const heading: Pt = i === PLANT ? [Math.sin(Math.PI / 8), -Math.cos(Math.PI / 8)] : path(s).heading
  const foot = (p: { at: Pt; heading: Pt }) => [shift(p.at, p.heading, -7, 0), shift(p.at, p.heading, 9, 0)]
  /** El brazo va al revés que el pie del mismo lado. */
  const swing = Math.max(-15, Math.min(15, (right.s - left.s) * 0.7))
  const arm = (side: 1 | -1) => stroke('body', 4, shift(at, heading, 0, side * 16), shift(at, heading, -side * swing, side * 21))
  return [
    stroke('body', 4, shift(at, heading, 0, -7), left.at),
    stroke('body', 4, shift(at, heading, 0, 7), right.at),
    stroke('body', 7, ...foot(left)),
    stroke('body', 7, ...foot(right)),
    stroke('body', 11, shift(at, heading, 0, -13), shift(at, heading, 0, 13)),
    arm(-1),
    arm(1),
    ring('body', 3, at, 9, 'surface'),
    // la nariz: hacia dónde mira
    stroke('body', 3, shift(at, heading, 10, -3), shift(at, heading, 14, 0), shift(at, heading, 10, 3)),
  ]
}

const court: Shape[] = [
  // por dónde va, y seguir derecho (para que se vea cuánto se abre)
  { ...stroke('gear', 2, START, TURN, shift(TURN, [DIAGONAL, -DIAGONAL], 92, 0)), dash: '4 6' } as Shape,
  { ...stroke('floor', 2, TURN, [TURN[0], 30]), dash: '4 6' } as Shape,
  stroke('care', 2, ...[0, 9, 18, 27, 36, 45].map((a): Pt => [TURN[0] + 40 * Math.sin((a * Math.PI) / 180), TURN[1] - 40 * Math.cos((a * Math.PI) / 180)])),
  ...PRINTS.map((p, i) => {
    const { at, heading } = printAt(p, i === PLANT)
    return stroke(i === PLANT ? 'care' : 'far', 7, shift(at, heading, -4, 0), shift(at, heading, 6, 0))
  }),
  arrow(shift(TURN, [DIAGONAL, -DIAGONAL], 92, 0), shift(TURN, [DIAGONAL, -DIAGONAL], 112, 0), 'gear'),
]

/** Una pose por pisada, desde la primera zancada. */
const steps = PRINTS.slice(1).map((_, i) => [...court, ...runner(i + 1)])
const stepText = (i: number) => (i < 3 ? 'Corré derecho' : i < PLANT ? 'Bajá la cadera, pasos cortos' : i === PLANT ? 'Plantá el pie de afuera' : 'Salí abierto, a 45°')

const openCut: SketchFigure = {
  name: 'Pique con cambio de dirección abierto',
  aliases: [],
  view: 'sketch',
  viewLabel: FROM_ABOVE,
  poses: steps,
  phases: [
    { to: 0, seconds: 0.6, text: 'Corré derecho' },
    ...steps.slice(1).map((_, k): Phase => {
      const i = k + 2
      const length = PRINTS[i].s - PRINTS[i - 1].s
      return { to: k + 1, seconds: i === PLANT ? 0.45 : 0.14 + length * 0.006, text: stepText(i), linear: true }
    }),
    { to: steps.length - 1, seconds: 1, text: 'Volvé caminando' },
    { to: 0, seconds: 0, text: 'Volvé caminando' },
  ],
  still: PLANT - 1,
  cues: ['Bajá la cadera y dá pasos cortos antes de girar.', 'Girá abierto: 45°, no más cerrado.', 'Empujá con el pie de afuera.'],
}

/* ── marcha en el lugar ── */

const knees = (near: boolean, far: boolean): Pose => {
  const up: [number, number] = [-6, -92]
  const down: [number, number] = [0, 0]
  const front: [number, number] = [138, 48]
  const back: [number, number] = [214, 128]
  const rest: [number, number] = [178, 120]
  return {
    anchor: [120, 92], torso: 2, leg: near ? up : down, foot: near ? 108 : 90, farLeg: far ? up : down, farFoot: far ? 108 : 90,
    arm: near ? back : far ? front : rest, farArm: far ? back : near ? front : rest,
  }
}
const highKnees: BodyFigure = {
  name: 'Marcha con rodillas altas en el lugar',
  aliases: [],
  view: 'side',
  anchor: 'hip',
  fixed: ['hip', 'shoulder'],
  poses: [knees(true, false), knees(false, false), knees(false, true)],
  phases: [
    { to: 0, seconds: 0.4, text: 'Rodilla a la altura de la cadera' },
    { to: 1, seconds: 0.35, text: 'Bajá y cambiá' },
    { to: 2, seconds: 0.35, text: 'Subí la otra' },
    { to: 2, seconds: 0.4, text: 'Brazo contrario adelante' },
    { to: 1, seconds: 0.35, text: 'Bajá y cambiá' },
    { to: 0, seconds: 0.35, text: 'Rodilla a la altura de la cadera' },
  ],
  still: 0,
  gear: [],
  zone: { joint: 'hip' },
  cues: ['Tronco derecho, sin irte para atrás.', 'Pisá suave con la punta del pie.', 'Brazos a 90°, cruzados con las piernas.'],
}

/* ── caminar con pendiente ── */

const climbing = cycle(
  { name: 'Caminata rápida en cinta inclinada', cues: ['Paso largo, sin llegar a trotar.', 'Tronco apenas adelante, desde los tobillos.', 'No te cuelgues de la baranda.'] },
  uphill(briskWalk, 1), 1, 'Caminá rápido en subida', TREADMILL,
)

const powerWalk = cycle(
  { name: 'Caminata muy rápida en cinta inclinada', cues: ['Lo más rápido que puedas sin trotar.', 'Brazos a 90°, marcando el ritmo.', 'No te cuelgues de la baranda.'] },
  uphill({ ...briskWalk, land: 31, off: -35, swingArm: 52, torso: 10 }, 2), 0.72, 'Muy rápido, sin trotar', TREADMILL,
)

export const CORRER: Figure[] = [
  climbing, powerWalk, highKnees,
  easyJog, jogWalk, stroll, brisk, treadmillSprint, hillSprint, accelerations, wallMarch,
  rhythmChanges, flatAccelerations, flatSprint, shortSprints, fifteens, openCut,
]
