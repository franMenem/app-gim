/* Máquinas, poleas, bici y remo. */
import type { Figure } from '../types'
import type { BodyFigure, Gear, Phase, Pose, Pt, Shape, SketchFigure } from '../types'
import { barCurl, lateralRaise, move } from './builders'
import { feet, front, legThrough, lower, pulley, reps, standing, variant } from './common'
import { STRENGTH } from './strength'
import { previous } from './previous'
import { FROM_ABOVE, ring, stroke } from './closeUp'

/** Sentado de frente en la máquina: las rodillas van de `knee` a los costados del centro. */
function hipSit(knee: number, ankle: number): Pose {
  const side = (sign: 1 | -1) => legThrough([120 + sign * 7, 122], [120 + sign * knee, 133], [120 + sign * ankle, 173])
  const [near, far] = [side(1), side(-1)]
  return { anchor: [120, 122], torso: 0, leg: near.spec, legShort: near.short, farLeg: far.spec, farLegShort: far.short, foot: 100, farFoot: 260, arm: [162, 176], farArm: [198, 184] }
}

/** `inside` = los apoyos van del lado de adentro de las rodillas (se cierra) o de afuera (se abre). */
function hipMachine(name: string, from: number, to: number, inside: boolean, texts: [string, string, string], cues: string[]): BodyFigure {
  const off = inside ? -7 : 7
  const pad = (knee: 'nearKnee' | 'farKnee', dx: number): Gear => ({ kind: 'path', points: [{ at: knee, dx, dy: -8 }, { at: knee, dx, dy: 8 }], width: 7, front: true })
  return {
    name,
    aliases: [],
    view: 'front',
    anchor: 'hip',
    fixed: ['hip', 'shoulder'],
    poses: [hipSit(from, from - 3), hipSit(to, to - 3)],
    phases: reps(1.5, 0.8, 2.5, texts),
    still: 1,
    gear: [
      { kind: 'path', points: [[96, 128], [144, 128]], width: 7 },
      { kind: 'path', points: [[120, 128], [120, 178]] },
      { kind: 'path', points: [[104, 178], [136, 178]] },
      pad('nearKnee', off), pad('farKnee', -off),
    ],
    zone: { joint: 'nearHip' },
    cues,
  }
}

const abductors = hipMachine('Abductores en máquina', 13, 38, false, ['Abrí las piernas', 'Frená afuera', 'Cerrá controlando'],
  ['Espalda apoyada en el respaldo.', 'Empujá con las rodillas, sin impulso.', 'Controlá la vuelta.'])

const adductors = hipMachine('Aductores en máquina', 38, 13, true, ['Cerrá las piernas', 'Apretá', 'Abrí controlando'],
  ['Espalda apoyada en el respaldo.', 'Abrí solo hasta donde no tire demasiado.', 'Sin golpes: controlá la vuelta.'])

const strength = (name: string) => STRENGTH.find((f) => f.name === name) as BodyFigure

const bike = strength('Sprints en bici Assault / spinning')

/** `turns` vueltas de pedal, cada una de cuatro posiciones. */
const pedalling = (turns: number, seconds: number, text: string): Phase[] =>
  Array.from({ length: turns }, () => [1, 2, 3, 0].map((to) => ({ to, seconds, text, linear: true }))).flat()

const bikeFifteens = variant(bike, {
  name: 'Bici intermitente 15-15',
  phases: [...pedalling(6, 0.16, 'Tramo vivo'), ...pedalling(2, 0.5, 'Tramo suave')],
  cues: ['Vivo y parejo de la primera a la última.', 'En los 15 suaves seguí pedaleando.', 'Sentado todo el tiempo: sin impacto.'],
})

const bikeRhythm = variant(bike, {
  name: 'Cambios de ritmo en bici',
  poses: bike.poses.map((p) => ({ ...p, torso: 32 })),
  phases: [...pedalling(3, 0.4, 'Tramo suave'), ...pedalling(5, 0.2, 'Tramo alegre')],
  cues: ['Alegre no es a fondo: tenés que poder terminar parejo.', 'La cadera quieta en el asiento.', 'En el tramo suave no dejes de pedalear.'],
})

/** Una polea baja delante, con el cable hasta la mano. */
const lowCable = (to: Parameters<typeof pulley>[1] = 'nearHand') => pulley([186, 168], to, 200)

const ropeCurl = variant(barCurl, {
  name: 'Curl martillo cuerda polea',
  gear: [...lowCable({ at: 'nearHand', dy: 9 }), { kind: 'path', points: [{ at: 'nearHand', dy: 9 }, { at: 'nearHand', dy: -4 }], width: 4, front: true }, { kind: 'disc', at: { at: 'nearHand', dy: 9 }, r: 3, solid: true, front: true }],
  cues: ['Palmas mirándose, una en cada punta de la cuerda.', 'Codos quietos.', 'Bajá controlado.'],
})

const cableCurl = variant(barCurl, {
  name: 'Curl polea baja',
  gear: [...lowCable(), { kind: 'disc', at: 'nearHand', r: 5, solid: true, front: true }],
  cues: ['Codos pegados al cuerpo y quietos.', 'Sin echarte hacia atrás.', 'Bajá controlando el cable.'],
})

const machineSit = { anchor: [100, 134] as Pt, torso: 6, leg: [0, -90] as [number, number] }

const machineDip = move(
  'Dips en máquina',
  { ...machineSit, arm: { rel: [6, 26], bend: 1 } },
  { ...machineSit, arm: { rel: [4, 53], bend: 1 } },
  [1, 0.5, 2.5], ['Empujá hacia abajo', 'Brazos estirados', 'Subí controlando'],
  [
    { kind: 'bench', from: [84, 140], to: [120, 140] },
    { kind: 'path', points: [[90, 138], [86, 88]], width: 7 },
    { kind: 'path', points: [[150, 64], [150, 178]], width: 4 },
    { kind: 'path', points: [[150, 96], 'nearHand'], width: 3 },
    { kind: 'disc', at: 'nearHand', r: 5, solid: true, front: true },
  ],
  ['Espalda apoyada y hombros abajo.', 'Codos hacia atrás, cerca del cuerpo.', 'Subí lento, sin encoger los hombros.'],
  { anchor: 'hip', fixed: ['hip', ...feet], zone: { joint: 'shoulder' } },
)

const pushBase = { ...standing(112), torso: 8 }

const pushTop: Pose = { ...pushBase, arm: [180, 40] }

const pushDown: Pose = { ...pushBase, arm: [180, 178] }

const pushdown = (name: string, gear: Gear[], cues: string[], aliases: string[] = []) =>
  move(name, pushTop, pushDown, [1, 0.6, 2], ['Estirá los brazos', 'Apretá el tríceps', 'Subí controlado'], gear, cues,
    { aliases, fixed: [...feet, 'nearElbow'], zone: { joint: 'nearElbow' } })

const highPulley = pulley([154, 12], 'nearHand', 196)

const pushdownCues = ['Codos pegados al cuerpo y quietos.', 'Estirá del todo, sin empujar con los hombros.', 'Subí controlando.']

const barPushdown = pushdown('Extensión tríceps polea', [...highPulley, { kind: 'disc', at: 'nearHand', r: 5, solid: true, front: true }], pushdownCues.slice(0, 2))

const rope: Gear[] = [{ kind: 'path', points: ['nearHand', { at: 'nearHand', dx: -3, dy: 10 }], width: 4, front: true }, { kind: 'disc', at: { at: 'nearHand', dx: -3, dy: 10 }, r: 3, solid: true, front: true }]

const ropePushdown = pushdown('Extensión tríceps polea alta (cuerda)', [...highPulley, ...rope], pushdownCues, ['Extensión tríceps polea (cuerda)'])

/* Fondos con las rodillas sobre la plataforma que ayuda a subir. */
const dips = previous('Fondos en paralelas (tronco vertical)')

const assistedDip = variant(dips, {
  name: 'Fondos en máquina asistida',
  poses: dips.poses.map((p) => ({ ...p, legShort: [0.25, 1] as [number, number], foot: 180, farFoot: 180 })),
  gear: [
    { kind: 'path', points: [{ at: 'hip', dy: 42 }, [120, 178]], width: 4 },
    { kind: 'path', points: [{ at: 'farKnee', dx: -8, dy: 8 }, { at: 'nearKnee', dx: 8, dy: 8 }], width: 8 },
    ...dips.gear,
  ],
  cues: ['Rodillas apoyadas en la plataforma.', 'Bajá hasta que el hombro quede a la altura del codo, no más.', 'Más peso en la máquina es más ayuda.'],
})

const oneArm = (arm: [number, number]): Pose => front(arm, { farArm: [200, 186] })

const cableRaise = variant(lateralRaise, {
  name: 'Lateral Raise polea (un brazo)',
  poses: [oneArm([184, 190]), oneArm([95, 91])],
  gear: pulley([60, 172], 'nearHand', 48),
  cues: ['La polea, del lado contrario al brazo que sube.', 'Hasta la altura del hombro.', 'Sin balancear el tronco.'],
})

const prone = { anchor: [112, 126] as Pt, torso: 90, neck: 84, arm: [178, 130] as [number, number] }

const legCurl = move(
  'Leg Curl acostado',
  { ...prone, leg: [91, 91], foot: 205 },
  { ...prone, leg: [190, 91], foot: 290 },
  [1, 0.5, 3], ['Talones hacia la cola', 'Apretá', 'Bajá en 3 segundos'],
  [
    { kind: 'path', points: [[44, 133], [184, 133]], width: 7 },
    { kind: 'path', points: [[60, 136], [60, 178]] },
    { kind: 'path', points: [[164, 136], [164, 178]] },
    { kind: 'disc', at: { at: 'nearAnkle', dy: -7 }, r: 6, solid: true, front: true },
  ],
  ['La cadera queda apoyada en el banco.', 'Bajá lento, sin soltar el peso.'],
  { anchor: 'hip', fixed: ['hip', 'shoulder'], zone: { joint: 'nearKnee' } },
)

const onePress = previous('Prensa a una pierna')

const legPress = variant(onePress, {
  name: 'Prensa inclinada',
  fixed: ['hip'],
  poses: onePress.poses.map((p) => ({ ...p, farLeg: p.leg, farFoot: p.foot, farArm: p.arm })),
  phases: reps(3, 0.4, 1, ['Bajá en 3 segundos', 'Sin despegar la cadera', 'Empujá']),
  still: 1,
  cues: ['La cadera y la espalda no se despegan del respaldo.', 'Las rodillas siguen la punta del pie.', 'No trabes las rodillas arriba.'],
})

const rowSeat = { anchor: [84, 148] as Pt, leg: { to: [150, 150] as Pt, bend: -1 as const }, foot: 20 }

const seatedRow = move(
  'Remo polea baja (sentado)',
  { ...rowSeat, torso: 14, arm: { rel: [52, 14], bend: 1 } },
  { ...rowSeat, torso: -4, arm: { rel: [6, 34], bend: 1 } },
  [1, 0.6, 2], ['Tirá hacia la panza', 'Juntá las escápulas', 'Volvé estirando'],
  [
    { kind: 'bench', from: [66, 155], to: [108, 155] },
    { kind: 'path', points: [[164, 134], [158, 168]], width: 6 },
    ...pulley([196, 132], 'nearHand', 210),
    { kind: 'disc', at: 'nearHand', r: 5, solid: true, front: true },
  ],
  ['Espalda larga, sin redondear.', 'El tronco casi no se mueve.', 'Codos cerca del cuerpo.'],
  { aliases: ['Remo polea sentado'], anchor: 'hip', fixed: ['hip', ...feet] },
)

/** Sentado con el pecho contra el apoyo, visto desde arriba: los brazos se abren hacia atrás. */
function reverseFly(open: number): Shape[] {
  const arm = (side: 1 | -1) => {
    const hand: Pt = [120 + side * (8 + 84 * open), 46 + 76 * open]
    return [
      stroke('body', 4, [120 + side * 20, 110], [120 + side * (16 + 40 * open), 76 + 40 * open], hand),
      ring('gear', 3, hand, 5, 'tone'),
    ]
  }
  return [
    stroke('gear', 8, [102, 92], [138, 92]),
    stroke('gear', 3, [104, 122], [136, 122], [136, 168], [104, 168], [104, 122]),
    stroke('body', 6, [108, 140], [100, 108], [96, 100]), stroke('body', 6, [132, 140], [140, 108], [144, 100]),
    stroke('body', 6, [108, 140], [132, 140]),
    stroke('body', 6, [120, 140], [120, 110]),
    stroke('body', 5, [100, 110], [140, 110]),
    ...arm(-1), ...arm(1),
    ring('body', 4, [120, 112], 13, 'surface'),
  ]
}

const reversePec: SketchFigure = {
  name: 'Reverse Fly máquina',
  aliases: [],
  view: 'sketch',
  viewLabel: FROM_ABOVE,
  poses: [reverseFly(0), reverseFly(1)],
  phases: reps(1.5, 0.8, 2.5, ['Abrí los brazos', 'Juntá las escápulas', 'Volvé despacio']),
  still: 1,
  cues: ['Pecho apoyado en el respaldo.', 'Brazos a la altura de los hombros.', 'Sin encoger los hombros.'],
}

const rower = move(
  'Sprints en remoergómetro, sin impacto',
  { anchor: [120, 146], torso: 28, leg: { to: [164, 158], bend: -1 }, foot: 30, arm: { rel: [50, 6], bend: 1 } },
  { anchor: [86, 146], torso: -18, leg: { to: [164, 158], bend: -1 }, foot: 30, arm: { rel: [20, 26], bend: 1 } },
  [0.5, 0.1, 1], ['Empujá con las piernas', 'Manos al abdomen', 'Volvé más lento'],
  [
    { kind: 'path', points: [[50, 164], [180, 164]], width: 4 },
    { kind: 'path', points: [[58, 164], [58, 178]] },
    { kind: 'path', points: [[180, 164], [180, 178]] },
    { kind: 'disc', at: [198, 146], r: 19, width: 4 },
    { kind: 'path', points: [{ at: 'hip', dx: -10, dy: 9 }, { at: 'hip', dx: 8, dy: 9 }], width: 7 },
    { kind: 'path', points: [[162, 146], [174, 168]], width: 6 },
    { kind: 'path', points: ['nearHand', [198, 140]], width: 2, front: true },
    { kind: 'disc', at: 'nearHand', r: 4, solid: true, front: true },
  ],
  ['Primero piernas, después tronco y al final brazos.', 'Espalda larga.', 'Sin impacto: los pies quedan apoyados.'],
  { anchor: 'hip', fixed: [...feet], zone: lower },
)

export const MACHINES: Figure[] = [
  abductors, adductors, bikeFifteens, bikeRhythm, ropeCurl, cableCurl, machineDip, barPushdown, ropePushdown, assistedDip, cableRaise, legCurl, legPress, seatedRow, reversePec, rower,
]
