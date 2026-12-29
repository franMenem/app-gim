/* Carrera y caminata, de costado. La persona se queda en el lugar y el apoyo se va hacia atrás, como en una cinta. */
import { LENGTHS } from '../kinematics'
import type { BodyFigure, Gear, Phase, Pose, Pt } from '../types'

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
const gears = [uphill(jog, 4), uphill({ ...sprint, land: 13, off: -23, swing: sprint.swing.map(([u, dx, up, foot]) => [u, dx * 0.82, up * 0.75, foot]), swingArm: 43, torso: 10 }, 5), uphill(sprint, 6)]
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

export const CORRER: BodyFigure[] = [easyJog, jogWalk, stroll, brisk, treadmillSprint, hillSprint, accelerations, wallMarch]
