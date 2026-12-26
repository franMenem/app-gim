import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { exerciseKey } from '../text'
import { parseRoutineCsv } from '../csv/parse'
import { FIGURES } from './catalog'
import { findFigure } from './find'
import { LENGTHS, solve } from './kinematics'
import { FLOOR_Y, scene, VIEWBOX } from './scene'
import { cycleSeconds, frameAt, stillFrame, type Frame } from './timeline'
import type { Figure, Pt, Skeleton } from './types'

const FIRST_BATCH = [
  'Back Squat', 'Box Jump al cajón', 'Press banca con barra', 'Lanzamiento de balón medicinal de pecho contra pared',
  'Bulgarian Split Squat con mancuernas', 'Press inclinado con mancuernas',
  'Flexiones con déficit lastradas (manos en paralelas bajas o discos)', 'Fondos en paralelas (tronco vertical)',
  'Flexiones diamante', 'Hanging Leg Raises', 'Dominadas (lastradas si podés)', 'Press militar con barra de pie',
  'Remo con barra a 45°', 'Peso muerto convencional', 'Peso muerto rumano (RDL)', 'Hip Thrust con barra',
  'Kettlebell Swing', 'Nordic Hamstring Curl', 'Elevación de talón unipodal con toalla bajo los dedos',
  'Spanish Squat isométrico (banda detrás de las rodillas)',
]

/** Todas las poses y 240 instantes del bucle. */
function frames(figure: Figure): Frame[] {
  const total = cycleSeconds(figure)
  return [
    ...figure.poses.map((_, i) => stillFrame(figure, i)),
    ...Array.from({ length: 240 }, (_, i) => frameAt(figure, (i / 240) * total)),
  ]
}

const distance = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1])

function segments(s: Skeleton): Array<[number, number]> {
  return (['near', 'far'] as const).flatMap((side): Array<[number, number]> => [
    [distance(s[`${side}Hip`], s[`${side}Knee`]), LENGTHS.thigh],
    [distance(s[`${side}Knee`], s[`${side}Ankle`]), LENGTHS.shin],
    [distance(s[`${side}Ankle`], s[`${side}Toe`]), LENGTHS.foot],
    [distance(s[`${side}Shoulder`], s[`${side}Elbow`]), LENGTHS.upperArm],
    [distance(s[`${side}Elbow`], s[`${side}Hand`]), LENGTHS.forearm],
  ]).concat([[distance(s.hip, s.shoulder), LENGTHS.torso], [distance(s.shoulder, s.head), LENGTHS.neck]])
}

describe.each(FIGURES.map((f) => [f.name, f] as const))('%s', (_, figure) => {
  test('los miembros conservan su largo durante todo el movimiento', () => {
    for (const frame of frames(figure)) {
      for (const [actual, expected] of segments(solve(figure, frame.pose))) expect(actual).toBeCloseTo(expected * (figure.scale ?? 1), 4)
    }
  })

  test('el anclaje y los apoyos no se mueven', () => {
    const start = solve(figure, figure.poses[0])
    for (const frame of frames(figure)) {
      const now = solve(figure, frame.pose)
      expect(distance(now[figure.anchor], frame.pose.anchor)).toBeLessThan(0.001)
      for (const joint of figure.fixed) expect([joint, distance(now[joint], start[joint]) < 0.5]).toEqual([joint, true])
    }
  })

  test('manos y pies llegan a sus puntos de contacto', () => {
    for (const frame of frames(figure)) {
      const s = solve(figure, frame.pose)
      const limbs = [
        [frame.pose.leg, s.nearAnkle], [frame.pose.farLeg, s.farAnkle],
        [frame.pose.arm, s.nearHand], [frame.pose.farArm, s.farHand],
      ] as const
      for (const [spec, end] of limbs) if (spec && !Array.isArray(spec) && 'to' in spec) expect(distance(end, spec.to)).toBeLessThan(0.5)
    }
  })

  test('nada sale del viewBox ni atraviesa el piso', () => {
    for (const frame of frames(figure)) {
      for (const shape of scene(figure, frame)) {
        const points = shape.type === 'line' ? shape.points : [shape.center]
        const margin = (shape.type === 'circle' ? shape.r : 0) + shape.width / 2
        for (const [x, y] of points) {
          const inside = x - margin >= 0 && x + margin <= VIEWBOX.width && y - margin >= 0
          // la zona a cuidar es una marca, no un objeto: puede asomar bajo el piso
          const aboveFloor = shape.tone === 'care' ? y + margin <= VIEWBOX.height : y + margin <= FLOOR_Y + 3
          expect([inside && aboveFloor, shape.tone, Math.round(x), Math.round(y)]).toEqual([true, shape.tone, Math.round(x), Math.round(y)])
        }
      }
    }
  })

  test('el ritmo es un bucle que vuelve al principio y los cuidados son 2 o 3', () => {
    expect(figure.phases[figure.phases.length - 1].to).toBe(0)
    expect(cycleSeconds(figure)).toBeGreaterThan(0)
    for (const phase of figure.phases) expect(figure.poses[phase.to]).toBeDefined()
    expect(figure.poses[figure.still]).toBeDefined()
    expect(figure.cues.length).toBeGreaterThanOrEqual(2)
    expect(figure.cues.length).toBeLessThanOrEqual(3)
  })
})

describe('catálogo', () => {
  test('los nombres y alias no se repiten', () => {
    const keys = FIGURES.flatMap((f) => [f.name, ...f.aliases].map(exerciseKey))
    expect(new Set(keys).size).toBe(keys.length)
  })

  test('los 20 ejercicios de la primera tanda, con el nombre del CSV, encuentran su croquis', () => {
    const parsed = parseRoutineCsv(readFileSync('data/rutina-demo.csv', 'utf8'))
    if (!parsed.ok) throw new Error('El CSV de la rutina no se pudo leer')
    const inCsv = new Set(parsed.draft.days.flatMap((d) => d.items.map((i) => i.name)))
    for (const name of FIRST_BATCH) {
      expect(inCsv).toContain(name)
      expect(findFigure(name), name).toBeDefined()
    }
    expect(new Set(FIRST_BATCH.map((n) => findFigure(n))).size).toBe(20)
  })

  test('la búsqueda ignora mayúsculas y tildes, y no adivina', () => {
    expect(findFigure('  box jump AL CAJON ')?.name).toBe('Box Jump al cajón')
    expect(findFigure('Sprint en bici de 6 seg')).toBeUndefined()
  })

  test('los cuidados obligatorios están', () => {
    expect(findFigure('Back Squat')?.cues).toContain('Bajá hasta que el muslo quede paralelo al piso. Más abajo, solo sin dolor y con los talones apoyados.')
    expect(findFigure('Box Jump al cajón')?.cues.join(' ')).toMatch(/bajá caminando.*sin impacto.*sprint en bici/is)
    expect(findFigure('Peso muerto convencional')?.cues.join(' ')).toMatch(/si la espalda se redondea, la serie termina/i)
  })

  test('en la sentadilla el muslo queda paralelo al piso, no más abajo', () => {
    const squat = findFigure('Back Squat')!
    for (const frame of frames(squat)) {
      const s = solve(squat, frame.pose)
      expect(s.hip[1]).toBeLessThanOrEqual(s.nearKnee[1] + 0.001)
    }
    const bottom = solve(squat, squat.poses[1])
    expect(bottom.hip[1]).toBeCloseTo(bottom.nearKnee[1], 4)
  })
})
