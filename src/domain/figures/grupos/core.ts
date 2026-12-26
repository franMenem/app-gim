/* Tanda 3: core. */
import type { BodyFigure, Figure, Gear, Pose, Pt, Shape, SketchFigure } from '../types'
import { BASE } from './base'
import { anchoredBand, feet, legThrough, lower, pulley, reps, variant } from './comun'
import { FROM_ABOVE } from './primerplano'

const base = (name: string) => BASE.find((f) => f.name.startsWith(name))!
const line = (...points: Pt[]): Gear => ({ kind: 'path', points, width: 3 })

/* ── reverse crunch: en banco declinado la cabeza queda arriba ── */

const curled = { leg: [-78, 132] as [number, number], foot: 100 }
const tucked = { leg: [-28, 220] as [number, number], foot: 100 }

const declineCrunch: BodyFigure = {
  name: 'Reverse Crunch en banco declinado',
  aliases: ['Reverse Crunch'],
  view: 'side',
  anchor: 'shoulder',
  fixed: ['shoulder', 'nearHand'],
  poses: [
    { anchor: [82, 131], torso: -72, neck: -74, arm: { to: [56, 122], bend: 1 }, ...tucked },
    { anchor: [82, 131], torso: -100, neck: -74, arm: { to: [56, 122], bend: 1 }, ...curled },
  ],
  phases: reps(2, 1, 2, ['Rodillas al pecho', 'Despegá la pelvis', 'Bajá en 2 segundos']),
  still: 1,
  gear: [{ kind: 'path', points: [[48, 129], [178, 170]], width: 7 }, line([60, 133], [60, 178]), line([168, 167], [168, 178])],
  zone: lower,
  cues: ['Rodillas al pecho, despegando la pelvis.', 'Bajá lento y sin balanceo.', 'El trabajo es del abdomen bajo.'],
}

const floorCrunch = variant(declineCrunch, {
  name: 'Reverse crunch en el piso con las piernas flexionadas',
  poses: [
    { anchor: [74, 170], torso: -91, neck: -90, arm: [93, 90], ...tucked },
    { anchor: [74, 170], torso: -114, neck: -90, arm: [93, 90], ...curled },
  ],
  fixed: ['shoulder'],
  gear: [],
  cues: ['Despegá la pelvis, sin patear.', 'Bajá lento y sin balanceo.'],
})

/* ── de rodillas ── */

const kneel = { leg: [90, -10] as [number, number], foot: -90 }
const crunchGear = pulley([200, 18], 'nearHand', 212)
const cableCrunch: BodyFigure = {
  name: 'Cable Crunch arrodillado',
  aliases: [],
  view: 'side',
  anchor: 'nearKnee',
  fixed: ['nearKnee', 'farKnee', ...feet],
  poses: [
    { anchor: [116, 173], torso: 14, neck: 28, curve: 0, arm: { rel: [17, -10], bend: 1 }, ...kneel },
    { anchor: [116, 173], torso: 80, neck: 128, curve: -9, arm: { rel: [22, 12], bend: 1 }, ...kneel },
  ],
  phases: reps(2, 1, 2, ['Enrollá la columna', 'Codos hacia las rodillas', 'Subí controlado']),
  still: 1,
  gear: crunchGear,
  zone: lower,
  cues: ['Flexioná la columna, no la cadera.', 'La cadera queda quieta.', 'Codos hacia las rodillas.'],
}

const bandCrunch = variant(cableCrunch, {
  name: 'Crunch arrodillado con banda anclada arriba',
  gear: anchoredBand([200, 18], 'nearHand', 212),
  cues: ['Flexioná la columna, no la cadera.', 'La cadera queda quieta.'],
})

const wheel = (r: number): Gear[] => [{ kind: 'disc', at: 'nearHand', r, width: 4, front: true }, { kind: 'disc', at: 'nearHand', r: 2, solid: true, front: true }]
const abWheel: BodyFigure = {
  name: 'Ab Wheel (rueda)',
  aliases: ['Ab Wheel'],
  view: 'side',
  anchor: 'nearKnee',
  fixed: ['nearKnee', 'farKnee', ...feet],
  poses: [
    { anchor: [82, 173], torso: 74, leg: [90, 0], foot: -90, arm: { to: [132, 168], bend: 1 } },
    { anchor: [82, 173], torso: 86, leg: [90, 56], foot: -90, arm: { to: [208, 168], bend: 1 } },
  ],
  phases: reps(3, 0.5, 1.5, ['Rodá hacia adelante en 3', 'Lumbar neutra', 'Volvé con el abdomen']),
  still: 1,
  gear: wheel(8),
  zone: lower,
  cues: ['Lumbar neutra, sin hundirla.', 'Andá solo hasta donde puedas volver sin arquear.', 'Glúteo y abdomen apretados.'],
}

const barRollout = variant(abWheel, {
  name: 'Roll-out con barra olímpica cargada',
  gear: wheel(11),
  cues: ['Lumbar neutra, sin hundirla.', 'Andá solo hasta donde puedas volver sin arquear.'],
})

/* ── woodchopper: de frente, el pie de atrás pivota ── */

const chop = (hip: number, torso: number, hands: Pt, farAnkle: Pt, farFoot: number): Pose => ({
  anchor: [hip, 93], torso, leg: { to: [142, 174], bend: -1 }, farLeg: { to: farAnkle, bend: 1 }, foot: 100, farFoot,
  arm: { to: [hands[0] + 2, hands[1] + 1], bend: -1 }, farArm: { to: [hands[0] - 2, hands[1] - 1], bend: 1 },
})

function chopper(name: string, poses: Pose[], texts: [string, string, string], gear: Gear[], cues: string[], aliases: string[] = []): BodyFigure {
  return {
    name,
    aliases,
    view: 'front',
    anchor: 'hip',
    fixed: ['nearAnkle'],
    poses,
    phases: reps(1, 0.4, 2, texts),
    still: 1,
    gear,
    zone: lower,
    cues,
  }
}

const highToLow = [chop(114, -8, [84, 46], [96, 174], 260), chop(124, 18, [149, 99], [106, 163], 165)]
const lowToHigh = [chop(112, -16, [99, 98], [96, 174], 260), chop(124, 8, [160, 44], [106, 163], 165)]
const downTexts: [string, string, string] = ['Bajá en diagonal girando', 'El pie de atrás pivota', 'Volvé en control']
const upTexts: [string, string, string] = ['Subí rápido girando', 'El pie de atrás pivota', 'Bajá en 2 segundos']
const chopCues = ['Rota el tronco y la cadera acompaña.', 'El pie de atrás pivota: la rodilla no se tuerce.', 'Brazos casi estirados, abdomen firme.']

const cableChop = (high: boolean): Gear[] => pulley(high ? [34, 16] : [34, 160], 'nearHand', 22)
const bandChop = (high: boolean): Gear[] => anchoredBand(high ? [34, 16] : [34, 160], 'nearHand', 22)

const choppers: BodyFigure[] = [
  chopper('Woodchopper polea alta → baja', highToLow, downTexts, cableChop(true), chopCues),
  chopper('Woodchopper con banda elástica anclada arriba', highToLow, downTexts, bandChop(true), chopCues.slice(0, 2)),
  chopper('Leñador con balón medicinal de arriba hacia abajo', highToLow, downTexts, [{ kind: 'ball', radius: 10 }], chopCues.slice(0, 2)),
  chopper('Woodchopper polea baja → alta (explosivo)', lowToHigh, upTexts, cableChop(false), chopCues),
  chopper('Woodchopper con banda elástica anclada abajo', lowToHigh, upTexts, bandChop(false), chopCues.slice(0, 2)),
]

/* ── flexión lateral ── */

const lean = (torso: number, curve: number, farArm: [number, number], arm: [number, number]): Pose => ({
  anchor: [120, 90], torso, curve, leg: [-4, -4], farLeg: [4, 4], foot: 100, farFoot: 260, arm, farArm,
})
const obliqueCrunch: BodyFigure = {
  name: 'Oblique Cable Crunch de pie',
  aliases: ['Oblique Cable Crunch'],
  view: 'front',
  anchor: 'hip',
  fixed: [...feet],
  poses: [lean(4, 0, [292, 40], [150, 215]), lean(-32, 6, [256, 10], [150, 215])],
  phases: reps(2, 1, 2, ['Flexioná hacia la polea', 'Apretá el costado', 'Volvé despacio']),
  still: 1,
  gear: pulley([44, 24], 'farHand', 30),
  zone: lower,
  cues: ['Flexión de costado, sin girar.', 'La cadera queda quieta.', 'La mano solo sostiene: trabaja el oblicuo.'],
}

const sideBend = variant(obliqueCrunch, {
  name: 'Flexión lateral de pie con mancuerna',
  poses: [lean(-2, 0, [292, 40], [176, 178]), lean(30, -6, [320, 70], [168, 172])],
  phases: reps(2, 0.5, 2, ['Bajá la mancuerna de costado', 'Sin rotar', 'Subí con el otro costado']),
  gear: [{ kind: 'dumbbells', only: 'near' }],
  cues: ['Flexión de costado, sin girar.', 'La cadera queda quieta.'],
})

/* ── Pallof: visto desde arriba, que es como se entiende la anti-rotación ── */

const stroke = (tone: 'body' | 'gear' | 'care' | 'far', width: number, ...points: Pt[]): Shape => ({ type: 'line', points, tone, width })
const ring = (tone: 'body' | 'gear' | 'far', width: number, center: Pt, r: number, fill?: 'surface' | 'tone', dash?: string): Shape => ({ type: 'circle', center, r, tone, width, fill, dash })

/** `out` de 0 (manos al pecho) a 1 (brazos estirados). */
function fromAbove(out: number, oneFoot: boolean, cable: number): Shape[] {
  const at = (from: Pt, to: Pt): Pt => [from[0] + (to[0] - from[0]) * out, from[1] + (to[1] - from[1]) * out]
  const hands = at([130, 112], [130, 48])
  const floor: Shape[] = oneFoot
    ? [stroke('gear', 3, [95, 100], [121, 100], [121, 138], [95, 138], [95, 100]), stroke('body', 9, [108, 130], [108, 108]), ring('far', 3, [154, 120], 9, undefined, '3 4')]
    : [stroke('far', 9, [104, 130], [104, 106]), stroke('far', 9, [156, 130], [156, 106])]
  return [
    ...floor,
    stroke('body', 7, [96, 144], [164, 144]),
    stroke('body', 5, [98, 144], at([92, 126], [108, 98]), [hands[0] - 4, hands[1]]),
    stroke('body', 5, [162, 144], at([168, 126], [152, 98]), [hands[0] + 4, hands[1]]),
    ring('body', 4, [130, 146], 15, 'surface'),
    stroke('body', 4, [125, 132], [130, 125], [135, 132]),
    ring('gear', 3, [26, 80], 9, 'tone'),
    stroke('gear', cable, [26, 80], hands),
    ring('body', 3, hands, 7, 'tone'),
    stroke('care', 3, [212, 118], [212, 56]),
    stroke('care', 3, [204, 68], [212, 56], [220, 68]),
  ]
}

function pallof(name: string, oneFoot: boolean, cable: number, cues: string[], aliases: string[] = []): SketchFigure {
  return {
    name,
    aliases,
    view: 'sketch',
    viewLabel: FROM_ABOVE,
    poses: [fromAbove(0, oneFoot, cable), fromAbove(1, oneFoot, cable)],
    phases: reps(2, 3, 2, ['Estirá los brazos', 'No gires', 'Volvé al pecho']),
    still: 1,
    cues,
  }
}

const pallofs: SketchFigure[] = [
  pallof('Pallof Press', false, 2, ['La polea tira de costado: no te dejes girar.', 'Pausa de 3 segundos con los brazos estirados.', 'Glúteo y abdomen apretados.']),
  pallof('Pallof unipodal en Airex', true, 2, ['No te dejes girar.', 'Rodilla estable, apenas flexionada.', 'Carga liviana.']),
  pallof('Pallof press con banda anclada', false, 4, ['La banda tira de costado: no te dejes girar.', 'Pausa de 3 segundos con los brazos estirados.'], ['Pallof con banda anclada']),
]

/* ── planchas ── */

const sidePlank = (torso: number, leg: number): Pose => ({
  anchor: [62, 175], torso, neck: -84, leg: [leg, leg], foot: 100, arm: [4, 2], farArm: [180, 90], farArmShort: [1, 0.35],
})
const plankSide: BodyFigure = {
  name: 'Side Plank',
  aliases: ['Plancha lateral'],
  view: 'side',
  scale: 0.9,
  anchor: 'farElbow',
  fixed: ['farElbow'],
  poses: [sidePlank(-68, -84), sidePlank(-78, -78)],
  phases: [
    { to: 1, seconds: 1, text: 'Subí la cadera' },
    { to: 1, seconds: 30, text: 'Sostené 30 segundos' },
    { to: 0, seconds: 1, text: 'Bajá controlado' },
    { to: 0, seconds: 1, text: 'Cambiá de lado' },
  ],
  still: 1,
  gear: [],
  zone: { joint: 'hip' },
  cues: ['Codo justo debajo del hombro.', 'De la cabeza a los pies en una línea.', 'No dejes caer la cadera.'],
}

const kneePlank = variant(plankSide, {
  name: 'Plancha lateral con la rodilla de abajo apoyada',
  poses: [
    { ...sidePlank(-62, -62), leg: [-124, -84] },
    { ...sidePlank(-72, -72), leg: [-132, -72] },
  ],
  cues: ['Codo justo debajo del hombro.', 'De la cabeza a las rodillas en una línea.'],
})

/* ── colgado ── */

const hang = base('Dominadas').poses[0]
function raise(sign: 1 | -1): Pose {
  const hip: Pt = [120, 96.9]
  const half = 5.46
  const near = legThrough([hip[0] + half, hip[1]], [hip[0] + half + sign * 26, 82], [hip[0] + half + sign * 14, 108], 0.78)
  const far = legThrough([hip[0] - half, hip[1]], [hip[0] - half + sign * 26, 90], [hip[0] - half + sign * 14, 116], 0.78)
  return { ...hang, leg: near.spec, legShort: near.short, farLeg: far.spec, farLegShort: far.short }
}
const twistRaise: BodyFigure = {
  name: 'Hanging Knee Raises con giro',
  aliases: ['Hanging Knee Raises'],
  view: 'front',
  scale: 0.78,
  anchor: 'shoulder',
  fixed: ['nearHand', 'farHand'],
  poses: [{ ...hang, legShort: [1, 1] }, raise(1), raise(-1)],
  phases: [
    { to: 1, seconds: 1.5, text: 'Rodillas a un costado' },
    { to: 1, seconds: 0.5, text: 'Apretá el oblicuo' },
    { to: 0, seconds: 1.5, text: 'Bajá sin balanceo' },
    { to: 2, seconds: 1.5, text: 'Ahora al otro lado' },
    { to: 2, seconds: 0.5, text: 'Apretá el oblicuo' },
    { to: 0, seconds: 1.5, text: 'Bajá sin balanceo' },
  ],
  still: 1,
  gear: base('Dominadas').gear,
  zone: lower,
  cues: ['Rodillas a los costados, subiendo la pelvis.', 'Sin balanceo: frená antes de cada repetición.'],
}

const hanging = base('Hanging Leg Raises')
const kneeRaise = variant(hanging, {
  name: 'Elevación de pelvis colgado con rodillas flexionadas',
  poses: [hanging.poses[0], { ...hanging.poses[1], torso: -28, leg: [6, -122], foot: 100 }],
  cues: ['Rodillas flexionadas; lo que sube es la pelvis.', 'Sin balanceo.'],
})

/* ── V-ups y hollow ── */

const flat: Pose = { anchor: [122, 171], torso: -90, neck: -86, leg: [-90, -90], foot: -20, arm: [-68, -68] }
const vShape: Pose = { anchor: [122, 171], torso: -40, neck: -30, leg: [-134, -134], foot: -60, arm: [64, 64] }
const vUps: BodyFigure = {
  name: 'V-Ups',
  aliases: [],
  view: 'side',
  anchor: 'hip',
  fixed: ['hip'],
  poses: [flat, vShape],
  phases: reps(1.5, 0.4, 2, ['Subí brazos y piernas', 'Tocá las puntas', 'Bajá controlado']),
  still: 1,
  gear: [],
  zone: lower,
  cues: ['Brazos y piernas suben a la vez.', 'La lumbar no se despega al bajar.', 'Bajá lento.'],
}

const tuckUps = variant(vUps, {
  name: 'V-ups con las rodillas flexionadas (tuck-ups)',
  poses: [flat, { ...vShape, leg: [-72, -142], arm: [84, 84] }],
  cues: ['Rodillas al pecho, subiendo el tronco a la vez.', 'La lumbar no se despega al bajar.'],
})

const hollowShape: Pose = { anchor: [122, 169], torso: -74, neck: -62, leg: [-104, -104], foot: -40, arm: [-56, -56] }
const hollow: BodyFigure = {
  name: 'Hollow Hold',
  aliases: [],
  view: 'side',
  anchor: 'hip',
  fixed: ['hip'],
  poses: [{ ...hollowShape, torso: -88, neck: -84, leg: [-92, -92], arm: [-68, -68] }, hollowShape],
  phases: [
    { to: 1, seconds: 1.5, text: 'Despegá hombros y piernas' },
    { to: 1, seconds: 30, text: 'Sostené 30 segundos' },
    { to: 0, seconds: 1.5, text: 'Bajá controlado' },
    { to: 0, seconds: 1, text: 'Descansá' },
  ],
  still: 1,
  gear: [],
  zone: lower,
  cues: ['La lumbar queda pegada al piso.', 'Si se despega, flexioná las rodillas.', 'Respirá corto, sin aguantar el aire.'],
}

const bentHollow = variant(hollow, {
  name: 'Hollow hold con las rodillas flexionadas',
  poses: [hollow.poses[0], { ...hollowShape, leg: [-90, -148] }],
  phases: hollow.phases,
  cues: ['La lumbar queda pegada al piso.', 'Respirá corto, sin aguantar el aire.'],
})

export const CORE: Figure[] = [
  declineCrunch, floorCrunch, cableCrunch, bandCrunch, abWheel, barRollout, ...choppers, obliqueCrunch, sideBend, ...pallofs,
  plankSide, kneePlank, twistRaise, kneeRaise, vUps, tuckUps, hollow, bentHollow,
]
