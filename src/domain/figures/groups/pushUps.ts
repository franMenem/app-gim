import type { BodyFigure, Gear, Pt } from '../types'
import { hands, reps } from './common'

/*
 * Push-ups with a straight body: the toes stay fixed and the body rotates around the ankle.
 * The angles come from the height the shoulder has to be at.
 */
const ANKLE_BELOW_TOE = 14
const BODY = 130
const KNEE_BODY = 88

type Setup = {
  /** Height of the surface where the feet (toes) and the hands rest. */
  toeY?: number
  handY?: number
  handX: number
  /** How high the shoulder stays above the hands at the bottom. */
  low?: number
}

const degrees = (cos: number) => (Math.acos(cos) * 180) / Math.PI

function push({ toeY = 177, handY = 176, handX, low = 8 }: Setup, name: string, cues: string[], gear: Gear[] = []): BodyFigure {
  const hand: Pt = [handX, handY]
  const angle = (above: number) => degrees((toeY - ANKLE_BELOW_TOE - (handY - above)) / BODY)
  const pose = (above: number) => {
    const a = angle(above)
    return { anchor: [40, toeY] as Pt, torso: a, leg: [a, a] as [number, number], foot: 170, arm: { to: hand, bend: 1 as const } }
  }
  return {
    name,
    aliases: [],
    view: 'side',
    anchor: 'nearToe',
    fixed: ['nearToe', 'farToe', ...hands],
    poses: [pose(53), pose(low)],
    phases: reps(3, 0.4, 0.9, ['Bajá en 3 segundos', 'Pecho cerca de las manos', 'Empujá']),
    still: 1,
    gear,
    zone: { joint: 'shoulder' },
    cues,
  }
}

const bench = (from: number, to: number, top: number): Gear => ({ kind: 'bench', from: [from, top + 4], to: [to, top + 4] })

/** With the hands lifting off, on the feet or on the knees. */
export function explosive(name: string, knees: boolean, cues: string[], toeY = 177, extra: Gear[] = []): BodyFigure {
  const hand: Pt = knees ? [150, 176] : [158, 176]
  const length = knees ? KNEE_BODY : BODY
  /** Height of the point the body rotates on: the knee or the ankle. */
  const pivot = knees ? 174 : toeY - ANKLE_BELOW_TOE
  const pose = (above: number, lifted = 0) => {
    const a = degrees((pivot - (176 - above)) / length)
    return {
      anchor: (knees ? [80, 174] : [40, toeY]) as Pt,
      torso: a,
      leg: (knees ? [125, a] : [a, a]) as [number, number],
      foot: knees ? 120 : 170,
      arm: { to: [hand[0], hand[1] - lifted] as Pt, bend: 1 as const },
    }
  }
  return {
    name,
    aliases: [],
    view: 'side',
    anchor: knees ? 'nearKnee' : 'nearToe',
    fixed: knees ? ['nearKnee', 'farKnee'] : ['nearToe', 'farToe'],
    poses: [pose(53), pose(12), pose(63, 14)],
    phases: [
      { to: 1, seconds: 0.9, text: 'Bajá controlado' },
      { to: 2, seconds: 0.4, text: 'Explotá: las manos despegan' },
      { to: 2, seconds: 0.25, text: 'Explotá: las manos despegan' },
      { to: 0, seconds: 0.35, text: 'Aterrizá suave' },
      { to: 0, seconds: 0.7, text: 'Aterrizá suave' },
    ],
    still: 2,
    gear: [...extra, { kind: 'path', points: [[hand[0] + 18, 172], [hand[0] + 18, 148]] }, { kind: 'path', points: [[hand[0] + 13, 155], [hand[0] + 18, 148], [hand[0] + 23, 155]] }],
    zone: { joint: 'nearHand' },
    cues,
  }
}

export const PUSH_UPS: BodyFigure[] = [
  explosive('Flexiones explosivas', false, [
    'Las manos despegan del piso en cada repetición.',
    'Cuerpo en una línea, sin hundir la cadera.',
    'Si cuesta, hacelas sobre las rodillas.',
  ]),
  explosive('Flexiones explosivas sobre las rodillas', true, [
    'Las manos despegan del piso en cada repetición.',
    'De rodillas a hombros en una línea, sin quebrar la cadera.',
  ]),
  push({ handX: 160 }, 'Flexiones lastradas con chaleco', [
    'Cuerpo en una línea, de la cabeza a los talones.',
    'Codos a unos 45° del cuerpo.',
    'Bajá en 3 segundos, sin rebotar.',
  ], [{ kind: 'load' }]),
  { ...push({ handX: 158 }, 'Flexiones con los codos pegados y chaleco', [
    'Codos rozando las costillas.',
    'Cuerpo en una línea, sin hundir la cadera.',
  ], [{ kind: 'load' }]), zone: { joint: 'nearElbow' } },
  push({ toeY: 141, handX: 165, low: 18 }, 'Flexiones con los pies elevados en un banco', [
    'Cuerpo en una línea: no hundas la cadera.',
    'Codos a unos 45° del cuerpo.',
  ], [bench(20, 56, 141)]),
  push({ toeY: 141, handX: 165, low: 18 }, 'Flexiones con los pies elevados y chaleco', [
    'Cuerpo en una línea: no hundas la cadera.',
    'Codos a unos 45° del cuerpo.',
  ], [bench(20, 56, 141), { kind: 'load' }]),
  push({ toeY: 141, handY: 163, handX: 162, low: 4 }, 'Flexiones con déficit y empeines apoyados en un banco', [
    'Empeines apoyados en el banco.',
    'El pecho baja más que las manos.',
  ], [bench(20, 56, 141), { kind: 'box', x: 151, y: 167, width: 22 }]),
  { ...push({ handY: 140, handX: 150, low: 10 }, 'Flexiones diamante con las manos elevadas en un banco', [
    'Manos en rombo, debajo del esternón.',
    'Codos rozando las costillas.',
  ], [bench(136, 174, 140), { kind: 'diamond', at: [52, 58] }]), zone: { joint: 'nearElbow' } },
]
