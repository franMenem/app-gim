/* Tanda 2: glúteo, rodilla y equilibrio. */
import type { BodyFigure, Gear, Phase, Pose, Pt } from '../types'
import { BASE } from './base'
import { anchoredBand, feet, hold, legThrough, lower, pulley, reps, upright, variant } from './common'

const base = (name: string) => BASE.find((f) => f.name.startsWith(name))!

/* ── superficies para hacer equilibrio ── */

const line = (...points: Pt[]): Gear => ({ kind: 'path', points, width: 3 })
export const AIREX: Gear[] = [line([90, 171], [134, 171], [134, 179], [90, 179], [90, 171])]
export const TOWEL: Gear[] = [line([92, 173], [132, 173]), line([92, 178], [132, 178]), line([132, 173], [136, 175], [132, 178])]
export const BOSU: Gear[] = [line([86, 179], [134, 179]), line([88, 179], [93, 171], [101, 166], [110, 164], [119, 166], [127, 171], [132, 179])]
export const BOSU_FLAT: Gear[] = [line([86, 164], [134, 164]), line([89, 165], [96, 174], [104, 178], [116, 178], [124, 174], [131, 165])]

/** Alto del tobillo sobre cada superficie. */
export const ON = { floor: 176, airex: 168, towel: 170, bosu: 161 }

/** Un ojo cerrado al lado de la cabeza. */
export const EYE_CLOSED: Gear[] = [
  { kind: 'path', points: [{ at: 'head', dx: 17, dy: -3 }, { at: 'head', dx: 21, dy: 1 }, { at: 'head', dx: 27, dy: 1 }, { at: 'head', dx: 31, dy: -3 }], width: 2, front: true },
  { kind: 'path', points: [{ at: 'head', dx: 19, dy: 0 }, { at: 'head', dx: 17, dy: 5 }], width: 2, front: true },
  { kind: 'path', points: [{ at: 'head', dx: 24, dy: 1 }, { at: 'head', dx: 24, dy: 7 }], width: 2, front: true },
  { kind: 'path', points: [{ at: 'head', dx: 29, dy: 0 }, { at: 'head', dx: 31, dy: 5 }], width: 2, front: true },
]

/* ── puentes ── */

const bridgeLegs = { leg: { to: [152, 175] as Pt, bend: -1 as const }, arm: [93, 90] as [number, number] }
const bridge: BodyFigure = {
  name: 'Puente de glúteo',
  aliases: ['Puente de glúteo sin banda con pausa de 3 seg'],
  view: 'side',
  anchor: 'shoulder',
  fixed: ['shoulder', ...feet],
  poses: [
    { anchor: [74, 170], torso: -91, neck: -90, ...bridgeLegs },
    { anchor: [74, 170], torso: -117, neck: -92, ...bridgeLegs },
  ],
  phases: reps(1.5, 2, 2, ['Subí la cadera', 'Pausa 2 segundos arriba', 'Bajá en 2 segundos']),
  still: 1,
  gear: [],
  zone: lower,
  cues: ['Pausa de 2 segundos arriba apretando el glúteo.', 'Empujá con los talones.', 'No arquees la espalda baja.'],
}

const kneeBand: Gear = { kind: 'path', points: [{ at: 'nearKnee', dx: -7, dy: -3 }, { at: 'nearKnee', dx: 7, dy: 3 }], width: 7, front: true }
/** La otra pierna estirada en el aire. */
const freeLeg = (p: Pose): Pose => ({ ...p, farLeg: [-122, -122], farFoot: -35 })

const bandBridge = variant(bridge, {
  name: 'Puente de glúteo con banda',
  aliases: ['Puente de glúteo con banda en las rodillas', 'Puente de glúteo a dos piernas con banda'],
  gear: [kneeBand],
  cues: ['Las rodillas empujan la banda hacia afuera.', 'Pausa de 2 segundos arriba.', 'No arquees la espalda baja.'],
})

const oneLegBridge = variant(bridge, {
  name: 'Puente de glúteo unipodal',
  fixed: ['shoulder', 'nearAnkle'],
  poses: bridge.poses.map(freeLeg),
  cues: ['Hacé los dos lados.', 'La cadera sube pareja, sin caerse de un lado.', 'Pausa de 2 segundos arriba.'],
})

/* Curl femoral deslizando los talones sobre una toalla, con la cadera arriba todo el tiempo. */
const sliding = (heel: number, foot: number): Pose => ({
  anchor: [58, 170], torso: -113, neck: -90, leg: { to: [heel, 173], bend: -1 }, foot, arm: [93, 90],
})
const towelUnder = (ankle: 'nearAnkle' | 'farAnkle'): Gear => ({ kind: 'path', points: [{ at: ankle, dx: -9, dy: 4 }, { at: ankle, dx: 9, dy: 4 }], width: 5, front: true })
const towelCurl: BodyFigure = {
  name: 'Curl femoral deslizante con toalla en puente',
  aliases: [],
  view: 'side',
  anchor: 'shoulder',
  fixed: ['shoulder', 'hip'],
  poses: [sliding(134, 50), sliding(181.4, 20)],
  phases: [
    { to: 1, seconds: 4, text: 'Estirá deslizando en 4 segundos' },
    { to: 1, seconds: 0.4, text: 'La cadera sigue arriba' },
    { to: 0, seconds: 2, text: 'Traé los talones' },
    { to: 0, seconds: 0.8, text: 'La cadera sigue arriba' },
  ],
  still: 1,
  gear: [
    // el recorrido de los talones
    { kind: 'path', points: [[134, 165], [178, 165]], width: 2, tone: 'floor', dash: '3 5' },
    towelUnder('nearAnkle'),
  ],
  zone: { joint: 'nearKnee', toward: 'hip' },
  cues: ['La cadera no toca el piso en ningún momento.', 'Estirá lento: 4 segundos.', 'Si no llegás, estirá menos.'],
}

/* Caída a posición de freno: de puntas con los brazos arriba a media sentadilla, con la punta del pie quieta. */
const BRAKE_TOE: Pt = [126, 177]
const brakeDrop: BodyFigure = {
  name: 'Caída a posición de freno',
  aliases: [],
  view: 'side',
  scale: 0.8,
  anchor: 'nearToe',
  fixed: ['nearToe', 'farToe'],
  poses: [
    { anchor: BRAKE_TOE, torso: 2, leg: [8, -2], foot: 148, arm: [24, 14], farArm: [8, 0] },
    { anchor: BRAKE_TOE, torso: 36, neck: 22, leg: [17, -62], foot: 90, arm: [236, 214], farArm: [224, 200] },
  ],
  phases: [
    { to: 0, seconds: 1.2, text: 'En puntas, brazos arriba' },
    { to: 1, seconds: 0.3, text: 'Caé rápido' },
    { to: 1, seconds: 2, text: 'Quieto 2 segundos' },
    { to: 0, seconds: 1.2, text: 'Volvé a las puntas' },
  ],
  still: 1,
  gear: [],
  zone: { joint: 'nearKnee' },
  cues: ['Frená con la cadera atrás y la espalda larga.', 'Las rodillas no se pasan hacia adelante ni se meten adentro.', 'Los pies casi no se despegan del piso.'],
}

/* Elevación de talón con la punta en el borde de un escalón: el talón baja más que el apoyo. */
const onStep = (foot: number): Pose => ({
  anchor: [128, 148], torso: 0, leg: [0, 0], foot, farLeg: [78, -8], farFoot: 150, arm: { rel: [46, 16], bend: 1 }, farArm: [202, 196],
})
const stepRaise: BodyFigure = {
  name: 'Elevación de talón unipodal en escalón con toalla bajo los dedos, sin lastre',
  aliases: [],
  view: 'side',
  scale: 0.85,
  anchor: 'nearToe',
  fixed: ['nearToe'],
  poses: [onStep(52), onStep(134)],
  phases: [
    { to: 1, seconds: 3, text: 'Subí en 3 segundos' },
    { to: 1, seconds: 2, text: 'Aguantá 2 segundos arriba' },
    { to: 0, seconds: 3, text: 'Bajá más allá del escalón en 3' },
    { to: 0, seconds: 0.6, text: 'Bajá más allá del escalón en 3' },
  ],
  still: 1,
  gear: [{ kind: 'wall', x: 170 }, { kind: 'box', x: 124, y: 153, width: 34 }, { kind: 'towel', at: [130, 151] }],
  zone: { joint: 'nearAnkle' },
  cues: ['Toalla enrollada bajo los dedos y sin peso.', 'El talón baja por debajo del escalón, controlado.', 'Hasta 3/10 de dolor está permitido.'],
}

/* Step-down hacia adelante desde un cajón bajo: el talón libre apenas toca. */
const frontStep: BodyFigure = {
  name: 'Step-down frontal desde un cajón de 15 cm',
  aliases: [],
  view: 'side',
  scale: 0.85,
  anchor: 'nearAnkle',
  fixed: ['nearAnkle'],
  poses: [
    { anchor: [112, 157], torso: 4, leg: [3, -6], farLeg: [-20, -20], farFoot: 80, arm: [112, 96] },
    { anchor: [112, 157], torso: 22, leg: [30, -76], farLeg: [-34, -28], farFoot: 66, arm: [104, 90] },
  ],
  phases: reps(3, 0.3, 1, ['Bajá en 3 segundos', 'El talón apenas toca', 'Subí con la de arriba']),
  still: 1,
  gear: [{ kind: 'box', x: 84, y: 161, width: 42 }],
  zone: { joint: 'nearKnee' },
  cues: ['La rodilla apunta al pie, sin irse hacia adentro.', 'El talón apenas toca: no descargues peso.', 'Bajá lento, con la cadera pareja.'],
}

const thrust = base('Hip Thrust')
const thrustBox = [thrust.gear[0]]

/* ── equilibrio a una pierna ── */

function stance(ankle: number): Pose[] {
  const pose: Pose = { anchor: [110, ankle], torso: 4, leg: [9, -14], farLeg: [78, -18], farFoot: 160, arm: [142, 112], farArm: [208, 232] }
  return [pose, { ...pose, torso: 8, leg: [12, -18], arm: [132, 100], farArm: [216, 240] }]
}

const balanceCues = ['Rodilla apenas flexionada, sin irse hacia adentro.', 'Mirá un punto fijo.', 'Hacé los dos lados.']

function balance(name: string, ankle: number, gear: Gear[], cues: string[], aliases: string[] = []): BodyFigure {
  return {
    name,
    aliases,
    view: 'side',
    anchor: 'nearAnkle',
    fixed: ['nearAnkle'],
    poses: stance(ankle),
    phases: [
      { to: 1, seconds: 2.5, text: 'Sostené 30 segundos' },
      { to: 0, seconds: 2.5, text: 'Corregí sin apoyar el otro pie' },
    ],
    still: 0,
    gear,
    zone: { joint: 'nearKnee' },
    cues,
  }
}

const closedCues = ['Cerrá los ojos solo si con los ojos abiertos estás estable.', 'Rodilla apenas flexionada.', 'Tené algo cerca para agarrarte.']

const balances: BodyFigure[] = [
  balance('Apoyo unipodal en Airex', ON.airex, AIREX, balanceCues),
  balance('Apoyo unipodal en Airex, ojos cerrados', ON.airex, [...AIREX, ...EYE_CLOSED], closedCues),
  balance('Apoyo unipodal sobre una toalla doblada', ON.towel, TOWEL, balanceCues),
  balance('Apoyo unipodal en el piso con ojos cerrados', ON.floor, EYE_CLOSED, closedCues),
  balance('Apoyo unipodal en BOSU del lado plano', ON.bosu, BOSU_FLAT, balanceCues),
]

/* Con pases de pelota contra la pared. */
function passes(name: string, ankle: number, gear: Gear[], cues: string[], aliases: string[] = []): BodyFigure {
  const catching: Pose = { anchor: [100, ankle], torso: 5, leg: [9, -14], farLeg: [78, -18], farFoot: 160, arm: { rel: [27, 16], bend: 1 } }
  const throwing: Pose = { ...catching, torso: 8, arm: { rel: [49, 2], bend: 1 } }
  return {
    name,
    aliases,
    view: 'side',
    anchor: 'nearAnkle',
    fixed: ['nearAnkle'],
    poses: [catching, throwing, { ...throwing, ball: [219, 70] }],
    phases: [
      { to: 1, seconds: 0.35, text: 'Pasá contra la pared' },
      { to: 2, seconds: 0.45, text: 'Mirada en la pelota' },
      { to: 1, seconds: 0.45, text: 'Mirada en la pelota' },
      { to: 0, seconds: 0.35, text: 'Recibí sin mover la rodilla' },
      { to: 0, seconds: 0.6, text: 'Recibí sin mover la rodilla' },
    ],
    still: 2,
    gear: [{ kind: 'wall', x: 230 }, { kind: 'ball', radius: 6 }, ...gear],
    zone: { joint: 'nearKnee' },
    cues,
  }
}

const passCues = ['Mirada en la pelota, rodilla estable.', 'Rodilla apenas flexionada, sin irse hacia adentro.']

const passing: BodyFigure[] = [
  passes('Unipodal en Airex + pases de pelota contra pared', ON.airex, AIREX, passCues, ['Unipodal en Airex con pases de pelota']),
  passes('Unipodal en el piso con pases de pelota contra la pared', ON.floor, [], passCues),
  passes('Unipodal sobre una toalla doblada con pases de pelota', ON.towel, TOWEL, passCues),
  passes('Unipodal en BOSU (lado domo) + pases de pelota', ON.bosu, BOSU, ['Pie en el centro del domo, rodilla estable.', 'Mirada en la pelota.', 'Si la rodilla se va hacia adentro, frená.']),
  passes('Unipodal en el piso con pases de pelota y empujones leves', ON.floor, [{ kind: 'path', points: [[42, 70], [72, 70]] }, { kind: 'path', points: [[64, 63], [72, 70], [64, 77]] }], ['Que alguien te empuje suave para sacarte de eje.', 'Rodilla estable, sin irse hacia adentro.']),
]

/* ── alcances en Y: de costado, con el dibujo de la Y en el piso ── */

const Y_MAP: Gear[] = [
  { kind: 'disc', at: [44, 46], r: 28, tone: 'floor', width: 2 },
  { kind: 'path', points: [[44, 46], [44, 24]] },
  { kind: 'path', points: [[44, 46], [25, 58]] },
  { kind: 'path', points: [[44, 46], [63, 58]] },
  { kind: 'disc', at: [44, 46], r: 4, solid: true },
]
const hipsHands = { arm: { rel: [3, 34] as Pt, bend: 1 as const } }
const yCenter: Pose = { anchor: [118, 176], torso: 2, leg: [2, -3], farLeg: [2, -3], ...hipsHands }
const yFront: Pose = { anchor: [118, 176], torso: 6, leg: [-34, -34], foot: 92, farLeg: [20, -44], ...hipsHands }
const yBack: Pose = { anchor: [118, 176], torso: 30, leg: [34, 34], foot: 100, farLeg: [20, -46], ...hipsHands }
const yBalance: BodyFigure = {
  name: 'Y-Balance (alcances)',
  aliases: ['Y-Balance'],
  view: 'side',
  anchor: 'farAnkle',
  fixed: ['farAnkle'],
  poses: [yCenter, yFront, yBack],
  phases: [
    { to: 1, seconds: 1.5, text: 'Alcanzá adelante' },
    { to: 1, seconds: 0.5, text: 'Tocá apenas' },
    { to: 0, seconds: 1.2, text: 'Volvé al centro' },
    { to: 2, seconds: 1.5, text: 'Alcanzá atrás, a cada lado' },
    { to: 2, seconds: 0.5, text: 'Tocá apenas' },
    { to: 0, seconds: 1.2, text: 'Volvé al centro' },
  ],
  still: 1,
  gear: Y_MAP,
  zone: { joint: 'farKnee' },
  cues: ['La rodilla de apoyo no se va hacia adentro.', 'Tocá apenas, sin cargar peso en ese pie.', 'Adelante y atrás hacia los dos lados, lento.'],
}

const yVariants: BodyFigure[] = [
  variant(yBalance, {
    name: 'Alcances en tres direcciones con una mano apoyada en la pared',
    poses: yBalance.poses.map((p) => ({ ...p, farArm: { to: [156, 72], bend: 1 } })),
    gear: [...Y_MAP, { kind: 'wall', x: 161 }],
    cues: ['Apoyá una mano en la pared para no perder el equilibrio.', 'La rodilla de apoyo no se va hacia adentro.'],
  }),
  variant(yBalance, {
    name: 'Alcances en tres direcciones tocando conos',
    gear: [...Y_MAP, line([168, 178], [174, 164], [180, 178], [168, 178]), line([56, 178], [62, 164], [68, 178], [56, 178])],
    cues: ['Tocá el cono apenas, sin voltearlo.', 'La rodilla de apoyo no se va hacia adentro.'],
  }),
]

/* ── peso muerto a una pierna ── */

function oneLegHinge(name: string, ankle: number, gear: Gear[], cues: string[]): BodyFigure {
  const up: Pose = { anchor: [118, ankle], torso: 3, leg: [3, -6], farLeg: [24, -6], farFoot: 120, arm: [180, 180] }
  const down: Pose = { anchor: [118, ankle], torso: 80, leg: [6, -24], farLeg: [94, 94], farFoot: 175, arm: [180, 180] }
  return {
    name,
    aliases: [],
    view: 'side',
    anchor: 'nearAnkle',
    fixed: ['nearAnkle'],
    poses: [up, down],
    phases: reps(3, 0.6, 1.2, ['Cadera atrás en 3 segundos', 'Pierna y tronco en línea', 'Volvé apretando el glúteo']),
    still: 1,
    gear,
    zone: { joint: 'nearKnee' },
    cues,
  }
}

const hinges: BodyFigure[] = [
  oneLegHinge('Single Leg RDL sin carga en Airex', ON.airex, AIREX, ['Espalda neutra; la cadera no se abre.', 'Rodilla de apoyo apenas flexionada.', 'Hacé los dos lados.']),
  oneLegHinge('Peso muerto a una pierna sin carga en el piso', ON.floor, [], ['Espalda neutra; la cadera no se abre.', 'Rodilla de apoyo apenas flexionada.']),
  { ...oneLegHinge('RDL a una pierna con mancuerna', ON.floor, [{ kind: 'dumbbells', only: 'near' }], ['Espalda neutra; la cadera no se abre.', 'La mancuerna baja cerca de la pierna.']), aliases: ['Single Leg RDL mancuerna'] },
]

/* ── Leg Extension: solo entre 90° y 45° de flexión ── */

const extensionSit = { anchor: [96, 128] as Pt, torso: -8, arm: { to: [100, 135] as Pt, bend: 1 as const } }
const rangeArc: Pt[] = [0, 9, 18, 27, 36, 45].map((a) => [138 + 50 * Math.sin((a * Math.PI) / 180), 128 + 50 * Math.cos((a * Math.PI) / 180)])
const chair: Gear[] = [line([82, 135], [132, 135]), line([84, 135], [76, 86]), line([90, 135], [90, 178]), line([122, 135], [122, 178])]
const legExtension: BodyFigure = {
  name: 'Leg Extension rango 90°→45°',
  aliases: ['Leg Extension', 'Leg Extension (rango parcial)'],
  view: 'side',
  anchor: 'hip',
  fixed: ['hip'],
  poses: [{ ...extensionSit, leg: [0, -90] }, { ...extensionSit, leg: [-45, -90] }],
  phases: reps(2, 1, 3, ['Subí en 2, solo hasta 45°', 'No estires más', 'Bajá en 3 segundos']),
  still: 1,
  gear: [...chair, { kind: 'path', points: rangeArc, tone: 'floor', width: 2, dash: '3 5' }, { kind: 'disc', at: { at: 'nearAnkle', dx: 5, dy: -7 }, r: 7, solid: true, front: true }],
  zone: { joint: 'nearKnee' },
  cues: ['Solo de 90° a 45° de flexión: nunca los últimos grados.', 'Subí en 2 segundos y bajá en 3.', 'Esfuerzo 6 o 7 de 10, sin dolor.'],
}

const bandExtension = variant(legExtension, {
  name: 'Extensión de rodilla sentado con banda, rango 90°→45°',
  gear: [...chair, legExtension.gear[4], { kind: 'path', points: [[90, 170], 'nearAnkle'], width: 3, front: true }],
  cues: ['Solo de 90° a 45° de flexión: nunca los últimos grados.', 'Banda atada atrás, en la pata de la silla.'],
})

/* ── prensa a una pierna ── */

const pressSeat = { anchor: [96, 150] as Pt, torso: -42, farLeg: { to: [126, 174] as Pt, bend: -1 as const }, foot: -32, farFoot: 90, arm: { to: [99, 154] as Pt, bend: 1 as const } }
const legPress: BodyFigure = {
  name: 'Prensa a una pierna',
  aliases: [],
  view: 'side',
  anchor: 'hip',
  fixed: ['hip', 'farAnkle'],
  poses: [
    { ...pressSeat, leg: { to: [132, 122], bend: -1 } },
    { ...pressSeat, leg: { to: [156, 108], bend: -1 } },
  ],
  phases: reps(1, 0.4, 4, ['Empujá', 'Sin trabar la rodilla', 'Bajá en 4 segundos']),
  still: 0,
  gear: [
    { kind: 'path', points: [[104, 166], [52, 117]], width: 7 },
    line([92, 162], [120, 162]),
    line([106, 162], [106, 178]),
    line([124, 162], [204, 104], [204, 178]),
    { kind: 'path', points: [{ at: 'nearAnkle', dx: 13, dy: 9 }, { at: 'nearAnkle', dx: -5, dy: -22 }], width: 7, front: true },
  ],
  zone: { joint: 'nearKnee' },
  cues: ['Una pierna por vez; el mismo peso en las dos.', 'La rodilla sigue la punta del pie.', 'No trabes la rodilla arriba.'],
}

/* ── extensión terminal ── */

const tkeFar = { farLeg: { to: [90, 175] as Pt, bend: -1 as const }, arm: [178, 170] as [number, number] }
const tke: BodyFigure = {
  name: 'Terminal Knee Extension (TKE) con banda',
  aliases: ['TKE con banda 3×15', 'TKE con banda'],
  view: 'side',
  anchor: 'nearAnkle',
  fixed: ['nearAnkle'],
  poses: [
    { anchor: [104, 176], torso: 0, leg: [18, -26], ...tkeFar },
    { anchor: [104, 176], torso: 0, leg: [0, 0], ...tkeFar },
  ],
  phases: reps(2, 2, 1.5, ['Estirá la rodilla', 'Apretá 2 segundos', 'Volvé despacio']),
  still: 1,
  gear: [{ kind: 'band', from: [200, 134], to: 'nearKnee' }],
  zone: { joint: 'nearKnee' },
  cues: ['Estirá la rodilla del todo, apretando el cuádriceps.', 'La banda va detrás de la rodilla.', 'El pie queda apoyado.'],
}

const cableTke = variant(tke, {
  name: 'TKE en polea baja con carga liviana',
  gear: pulley([200, 134], { at: 'nearKnee', dx: -5 }, 212),
  cues: ['Carga liviana detrás de la rodilla.', 'Estirá la rodilla del todo, apretando el cuádriceps.'],
})

/* ── caminata lateral: de frente, con las rodillas siempre por fuera ── */

/** `near`/`far` son los tobillos; la rodilla queda siempre por fuera de la línea cadera→pie. */
function wide(center: number, hipY: number, near: number, far: number, lift: { near?: number; far?: number } = {}): Pose {
  const side = (sign: 1 | -1, x: number, up: number) => {
    const hip: Pt = [center + sign * 7, hipY]
    const ankle: Pt = [x, 174 - up]
    return legThrough(hip, [(hip[0] + ankle[0]) / 2 + sign * 8, (hip[1] + ankle[1]) / 2], ankle)
  }
  const [a, b] = [side(1, near, lift.near ?? 0), side(-1, far, lift.far ?? 0)]
  return { anchor: [center, hipY], torso: 0, leg: a.spec, legShort: a.short, farLeg: b.spec, farLegShort: b.short, foot: 100, farFoot: 260, arm: [160, 190], farArm: [200, 170] }
}

const monsterPoses = [wide(120, 100, 138, 102), wide(128, 100, 158, 102, { near: 5 }), wide(112, 100, 138, 82, { far: 5 })]
function monster(name: string, band: Gear, cues: string[]): BodyFigure {
  return {
    name,
    aliases: [],
    view: 'front',
    anchor: 'hip',
    fixed: [],
    poses: monsterPoses,
    phases: [
      { to: 1, seconds: 0.9, text: 'Paso corto al costado' },
      { to: 0, seconds: 0.9, text: 'Juntá sin aflojar la banda' },
      { to: 2, seconds: 0.9, text: 'Ahora al otro lado' },
      { to: 0, seconds: 0.9, text: 'Juntá sin aflojar la banda' },
    ],
    still: 1,
    gear: [band, { kind: 'path', points: [[150, 24], [180, 24]] }, { kind: 'path', points: [[172, 18], [180, 24], [172, 30]] }],
    zone: { joint: 'nearKnee' },
    cues,
  }
}

const monsters: BodyFigure[] = [
  { ...monster('Monster walk lateral con banda', { kind: 'path', points: ['farAnkle', 'nearAnkle'], width: 3, front: true }, ['Rodillas hacia afuera, nunca hacia adentro.', 'Pasos cortos, sin juntar los pies.', 'La banda siempre tensa.']), aliases: ['Monster Walks isométrico con banda (si tenés)'] },
  monster('Caminata lateral con minibanda en las rodillas', { kind: 'path', points: ['farKnee', 'nearKnee'], width: 4, front: true }, ['Rodillas hacia afuera, empujando la minibanda.', 'Pasos cortos, la banda siempre tensa.']),
]

/* ── bajada lateral del cajón, de frente ── */

function stepDownPose(hipY: number, center: number, nearKnee: Pt, farKnee: Pt, farAnkle: Pt): Pose {
  const near = legThrough([center + 7, hipY], nearKnee, [134, 158])
  const far = legThrough([center - 7, hipY], farKnee, farAnkle)
  return { anchor: [134, 158], torso: 0, leg: near.spec, legShort: near.short, farLeg: far.spec, farLegShort: far.short, foot: 100, farFoot: 260, arm: [146, 140], farArm: [214, 220] }
}

const stepDown: BodyFigure = {
  name: 'Lateral Step-Down (cajón 15-20 cm)',
  aliases: ['Lateral Step-Down'],
  view: 'front',
  anchor: 'nearAnkle',
  fixed: ['nearAnkle'],
  poses: [stepDownPose(80, 124, [139, 119], [108, 119], [100, 158]), stepDownPose(96, 122, [141, 127], [108, 135], [104, 174])],
  phases: reps(3, 0.3, 1, ['Bajá en 3 segundos', 'El talón apenas toca', 'Subí con la de arriba']),
  still: 1,
  gear: [{ kind: 'box', x: 118, y: 161, width: 40 }, { kind: 'path', points: ['nearKnee', 'nearToe'], tone: 'care', width: 2, dash: '3 4', front: true }],
  zone: { joint: 'nearKnee' },
  cues: ['Rodilla alineada con el segundo dedo del pie.', 'El talón apenas toca el piso.', 'Frente al espejo: si la rodilla se va adentro, cortá.'],
}

const wallStepDown = variant(stepDown, {
  name: 'Step-down lateral con una mano apoyada en la pared',
  poses: stepDown.poses.map((p) => ({ ...p, arm: { to: [170, 62], bend: 1 }, farArm: [214, 220] })),
  gear: [...stepDown.gear, { kind: 'wall', x: 174 }],
  cues: ['Una mano en la pared, sin colgarte.', 'Rodilla alineada con el segundo dedo del pie.'],
})

/* ── Peterson ── */

const petersonArms = { arm: [178, 176] as [number, number] }
const peterson: BodyFigure = {
  name: 'Peterson Step-Up (VMO)',
  aliases: ['Peterson step-up (VMO) sin peso', 'Peterson Step-Up'],
  view: 'side',
  scale: 0.85,
  anchor: 'hip',
  fixed: ['nearAnkle'],
  poses: [
    { anchor: [118, 102], torso: 3, leg: { to: [130, 156], bend: -1 }, foot: 126, farLeg: { to: [108, 172], bend: -1 }, ...petersonArms },
    { anchor: [128, 86], torso: 2, leg: { to: [130, 156], bend: -1 }, foot: 126, farLeg: { to: [124, 156], bend: -1 }, ...petersonArms },
  ],
  phases: reps(1.5, 0.5, 2, ['Subí con la parte interna', 'Cadera arriba', 'Bajá en 2 segundos']),
  still: 0,
  gear: [{ kind: 'box', x: 120, y: 167, width: 32 }, { kind: 'path', points: [[123, 164], [134, 164]], width: 6 }],
  zone: { joint: 'nearKnee' },
  cues: ['Talón elevado sobre un disco.', 'Subí con el cuádriceps, sin impulso de la de atrás.', 'La rodilla sigue la punta del pie.'],
}

/* ── estocada lateral ── */

/** Pies fijos y anchos; la cadera va hacia la pierna derecha, que se dobla con la rodilla sobre el pie. */
export function side(center: number, hipY: number, nearKnee: Pt, farKnee: Pt, extra: Partial<Pose> = {}): Pose {
  const near = legThrough([center + 7, hipY], nearKnee, [166, 174])
  const far = legThrough([center - 7, hipY], farKnee, [78, 174])
  return { anchor: [166, 174], torso: 0, leg: near.spec, legShort: near.short, farLeg: far.spec, farLegShort: far.short, foot: 100, farFoot: 260, arm: [170, 320], farArm: [190, 40], armShort: [0.8, 0.6], ...extra }
}
export const SIDE_STAND = side(122, 101, [148, 137], [96, 137])

const goblet: Gear = { kind: 'disc', at: { at: 'shoulder', dy: 17 }, r: 8, width: 4, front: true }
const sideLunge: BodyFigure = {
  name: 'Lateral Lunge excéntrico (frenada)',
  aliases: ['Lateral Lunge excéntrico'],
  view: 'front',
  anchor: 'nearAnkle',
  fixed: ['nearAnkle'],
  poses: [SIDE_STAND, side(146, 122, [176, 145], [107, 147])],
  phases: reps(3, 0.5, 1, ['Frená bajando en 3 segundos', 'Pie completo apoyado', 'Empujá de vuelta']),
  still: 1,
  gear: [goblet],
  zone: { joint: 'nearKnee' },
  cues: ['Frená la bajada en 3 segundos.', 'Pie completo apoyado.', 'La rodilla sigue la punta, sin irse adentro.'],
}

const shortLunge = variant(sideLunge, {
  name: 'Estocada lateral con peso corporal y ida corta, pie completo apoyado',
  poses: [SIDE_STAND, side(136, 112, [164, 140], [103, 143])],
  gear: [],
  cues: ['Ida corta y pie completo apoyado.', 'La rodilla sigue la punta, sin irse adentro.'],
})

/* Sumo: pies bien abiertos y puntas afuera; se baja hasta el muslo paralelo y no más. */
const sumo = (hip: number): Pose => ({
  anchor: [120, hip], torso: 0,
  leg: { to: [156, 176], bend: -1 }, farLeg: { to: [84, 176], bend: 1 }, foot: 100, farFoot: 260,
  arm: { rel: [-7, 18], bend: 1 }, farArm: { rel: [7, 18], bend: -1 },
})
const sumoSquat: BodyFigure = {
  name: 'Sentadilla sumo goblet con pausa abajo',
  aliases: [],
  view: 'front',
  anchor: 'hip',
  fixed: ['nearAnkle', 'farAnkle'],
  poses: [sumo(101), sumo(134)],
  phases: reps(3, 2, 1, ['Bajá en 3 segundos', 'Pausa 2 segundos abajo', 'Subí empujando el piso']),
  still: 1,
  gear: [goblet],
  zone: { joint: 'nearKnee' },
  cues: ['Pies más abiertos que los hombros, puntas afuera.', 'Las rodillas siguen a las puntas.', 'Hasta el muslo paralelo, pecho alto.'],
}

/* ── trineo hacia atrás ── */

const pull = (near: Pt, far: Pt, hipX = 92): Pose => ({ anchor: [hipX, 100], torso: -9, leg: { to: near, bend: -1 }, farLeg: { to: far, bend: -1 }, arm: { rel: [47, 22], bend: 1 } })
const steps = [pull([112, 174], [74, 174]), pull([92, 160], [92, 174]), pull([74, 174], [112, 174]), pull([92, 174], [92, 160])]
const walking: Phase[] = [1, 2, 3, 0].map((to) => ({ to, seconds: 0.55, text: 'Caminá hacia atrás', linear: true }))
const backArrow: Gear[] = [line([74, 24], [40, 24]), line([48, 18], [40, 24], [48, 30])]

const sled: BodyFigure = {
  name: 'Arrastre de trineo hacia atrás',
  aliases: [],
  view: 'side',
  anchor: 'hip',
  fixed: ['hip'],
  poses: steps,
  phases: walking,
  still: 0,
  gear: [
    ...backArrow,
    line([176, 176], [226, 176]),
    line([190, 176], [190, 148]),
    { kind: 'disc', at: [210, 166], r: 9, solid: true },
    { kind: 'path', points: ['nearHand', [190, 160]], width: 2, front: true },
  ],
  zone: { joint: 'nearKnee' },
  cues: ['Pasos cortos, apoyando primero la punta.', 'Las rodillas siguen la punta del pie.', 'Si no hay trineo, cambialo por TKE 3×15.'],
}

const treadmill = variant(sled, {
  name: 'Caminata hacia atrás en cinta inclinada',
  gear: [...backArrow, line([52, 178], [150, 178]), line([150, 178], [146, 92]), line([132, 92], [146, 92])],
  cues: ['Pasos cortos, apoyando primero la punta.', 'Agarrate de la baranda al empezar.'],
})

/* ── plancha de Copenhagen: de costado al que mira, con la pierna de arriba en el banco ── */

const plank = (torso: number, thigh: number): Pose => ({
  anchor: [66, 175], torso, neck: -90, leg: [thigh, thigh], farLeg: [-92, -68], arm: [180, 90], armShort: [1, 0.35], farArm: [95, 95],
})
const copenhagen: BodyFigure = {
  name: 'Copenhagen Plank (palanca larga, pie apoyado en banco)',
  aliases: ['Copenhagen Plank'],
  view: 'side',
  scale: 0.9,
  anchor: 'nearElbow',
  fixed: ['nearElbow'],
  poses: [plank(-77, -97), plank(-90, -90)],
  phases: [
    { to: 1, seconds: 1, text: 'Subí la cadera' },
    { to: 1, seconds: 20, text: 'Sostené 20 a 25 segundos' },
    { to: 0, seconds: 1, text: 'Bajá controlado' },
    { to: 0, seconds: 1, text: 'Cambiá de lado' },
  ],
  still: 1,
  gear: [{ kind: 'bench', from: [168, 155], to: [204, 155] }],
  zone: { joint: 'hip' },
  cues: ['De hombros a pies en una línea.', 'Codo justo debajo del hombro.', 'Si cuesta, apoyá la rodilla en el banco.'],
}

const kneeCopenhagen = variant(copenhagen, {
  name: 'Copenhagen con la rodilla apoyada (palanca corta)',
  gear: [{ kind: 'bench', from: [130, 155], to: [160, 155] }],
  cues: ['La rodilla de arriba apoyada en el banco.', 'De hombros a rodilla en una línea.'],
})

/* ── almeja: acostado de lado, se abre la rodilla de arriba ── */

function clam(knee: Pt): Pose {
  const hip: Pt = [96, 160]
  const top = legThrough(hip, knee, [122, 171])
  const bottom = legThrough(hip, [133, 170], [122, 175])
  return { anchor: hip, torso: -90, leg: top.spec, legShort: top.short, farLeg: bottom.spec, farLegShort: bottom.short, foot: 100, arm: [180, 270], armShort: [0.55, 1], farArm: [104, 96], farArmShort: [1, 1] }
}
const clamshell: BodyFigure = {
  name: 'Clamshell con banda',
  aliases: ['Clamshell'],
  view: 'side',
  anchor: 'hip',
  fixed: ['hip', 'shoulder'],
  poses: [clam([134, 167]), clam([124, 132])],
  phases: reps(2, 1, 2, ['Abrí la rodilla de arriba', 'Frená arriba', 'Cerrá despacio']),
  still: 1,
  gear: [{ kind: 'path', points: ['farKnee', 'nearKnee'], width: 4, front: true }],
  zone: { joint: 'nearKnee' },
  cues: ['Talones juntos: solo se abre la rodilla.', 'No ruedes la cadera hacia atrás.', 'El glúteo medio es el que alinea la rodilla.'],
}

/* ── alternativas sobre poses que ya estaban ── */

const spanish = base('Spanish Squat')
const nordic = base('Nordic')

/** Sentadilla en la pared: la tibia vertical y la flexión que se pida. */
export function wallSit(degrees: number): BodyFigure {
  const hipX = 108 - 42 * Math.sin((degrees * Math.PI) / 180)
  return variant(spanish, {
    name: `Sentadilla isométrica en la pared a ${degrees}° de flexión`,
    poses: [{ anchor: [108, 176], torso: 0, leg: [0, -degrees], arm: [160, 140] }],
    phases: hold(45, 'Sostené apoyado en la pared'),
    gear: [{ kind: 'wall', x: hipX - 6 }],
    cues: [`Rodillas a ${degrees}°, no más abajo.`, 'Espalda contra la pared y peso en las dos piernas.', 'Respirá: no aguantes el aire.'],
  })
}

const variants: BodyFigure[] = [
  wallSit(60),
  wallSit(70),
  variant(spanish, {
    name: 'Sentadilla goblet isométrica en el punto bajo, rodillas a 70°',
    poses: [{ anchor: [108, 176], torso: 22, leg: [20, -50], arm: { rel: [13, 15], bend: 1 } }],
    gear: upright(),
    cues: ['Frená con las rodillas a unos 70°.', 'Peso repartido en las dos piernas.', 'Respirá: no aguantes el aire.'],
  }),
  variant(nordic, {
    name: 'Nordic asistido con banda elástica',
    gear: [...nordic.gear, ...anchoredBand([30, 60], 'shoulder', 22)],
    cues: ['De rodillas a hombros en una línea.', 'La banda te ayuda a frenar y a volver.'],
  }),
  variant(thrust, {
    name: 'Hip thrust en banco sin peso',
    gear: thrustBox,
    cues: ['Pausa arriba apretando el glúteo.', 'Tronco y muslos en línea: no arquees la espalda.'],
  }),
  variant(thrust, {
    name: 'Hip thrust en banco sin peso, con banda en las rodillas',
    gear: [...thrustBox, kneeBand],
    cues: ['Las rodillas empujan la banda hacia afuera.', 'Pausa arriba apretando el glúteo.'],
  }),
  variant(thrust, {
    name: 'Hip thrust unipodal con peso corporal',
    aliases: ['Hip thrust unipodal en banco sin peso'],
    fixed: ['shoulder', 'nearAnkle'],
    poses: thrust.poses.map(freeLeg),
    gear: thrustBox,
    cues: ['La cadera sube pareja, sin caerse de un lado.', 'Pausa arriba apretando el glúteo.'],
  }),
  variant(thrust, {
    name: 'Hip thrust con mancuerna sobre la cadera',
    gear: [...thrustBox, { kind: 'path', points: [{ at: 'hip', dx: -9, dy: -8 }, { at: 'hip', dx: 9, dy: -8 }], front: true }, { kind: 'path', points: [{ at: 'hip', dx: -9, dy: -13 }, { at: 'hip', dx: -9, dy: -3 }], width: 5, front: true }, { kind: 'path', points: [{ at: 'hip', dx: 9, dy: -13 }, { at: 'hip', dx: 9, dy: -3 }], width: 5, front: true }],
    cues: ['Sostené la mancuerna con las manos.', 'Pausa arriba apretando el glúteo.'],
  }),
]

export const RODILLA: BodyFigure[] = [
  clamshell, bridge, bandBridge, oneLegBridge, towelCurl, brakeDrop, stepRaise, frontStep, ...balances, ...passing, yBalance, ...yVariants, ...hinges,
  legExtension, bandExtension, legPress, tke, cableTke, ...monsters, stepDown, wallStepDown, peterson,
  sideLunge, shortLunge, sumoSquat, sled, treadmill, copenhagen, kneeCopenhagen, ...variants,
]
