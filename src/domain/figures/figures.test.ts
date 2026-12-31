import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { exerciseKey } from '../text'
import { parseRoutineCsv } from '../csv/parse'
import { FIGURES } from './catalog'
import { findFigure } from './find'
import { LENGTHS, solve } from './kinematics'
import { FLOOR_Y, frameBox, scene, VIEWBOX } from './scene'
import { cycleSeconds, frameAt, stillFrame, type Frame } from './timeline'
import type { BodyFigure, Figure, Pose, Pt, Skeleton } from './types'

const FIRST_BATCH = [
  'Back Squat', 'Box Jump al cajón', 'Press banca con barra', 'Lanzamiento de balón medicinal de pecho contra pared',
  'Bulgarian Split Squat con mancuernas', 'Press inclinado con mancuernas',
  'Flexiones con déficit lastradas (manos en paralelas bajas o discos)', 'Fondos en paralelas (tronco vertical)',
  'Flexiones diamante', 'Hanging Leg Raises', 'Dominadas (lastradas si podés)', 'Press militar con barra de pie',
  'Remo con barra a 45°', 'Peso muerto convencional', 'Peso muerto rumano (RDL)', 'Hip Thrust con barra',
  'Kettlebell Swing', 'Nordic Hamstring Curl', 'Elevación de talón unipodal con toalla bajo los dedos',
  'Spanish Squat isométrico (banda detrás de las rodillas)',
]

/** Every pose and 240 instants of the loop. */
function frames(figure: Figure): Frame[] {
  const total = cycleSeconds(figure)
  return [
    ...figure.poses.map((_, i) => stillFrame(figure, i)),
    ...Array.from({ length: 240 }, (_, i) => frameAt(figure, (i / 240) * total)),
  ]
}

const distance = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1])

/** Distance from a point to a segment. */
function toSegment(p: Pt, a: Pt, b: Pt): number {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]]
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)))
  return distance(p, [a[0] + dx * t, a[1] + dy * t])
}

// These tests check hundreds of thousands of points, and one passing `expect` per point takes minutes on GitHub. In
// the loops over instants the condition is computed here and `expect` is called only when it does not hold, so that it
// fails with its usual message. Each condition is the same one its `expect` evaluates (with `!`, so a NaN fails too).

/** Each limb with the length it should have: its own, shortened only by the foreshortening the pose declares. */
function segments(s: Skeleton, pose: Pose): Array<[number, number]> {
  return (['near', 'far'] as const).flatMap((side): Array<[number, number]> => {
    const near = side === 'near'
    const leg = (near ? pose.legShort : pose.farLegShort ?? pose.legShort) ?? [1, 1]
    const arm = (near ? pose.armShort : pose.farArmShort ?? pose.armShort) ?? [1, 1]
    for (const k of [...leg, ...arm]) if (!(k <= 1.0001)) expect(k).toBeLessThanOrEqual(1.0001)
    return [
      [distance(s[`${side}Hip`], s[`${side}Knee`]), LENGTHS.thigh * leg[1]],
      [distance(s[`${side}Knee`], s[`${side}Ankle`]), LENGTHS.shin * leg[0]],
      [distance(s[`${side}Ankle`], s[`${side}Toe`]), LENGTHS.foot],
      [distance(s[`${side}Shoulder`], s[`${side}Elbow`]), LENGTHS.upperArm * arm[0]],
      [distance(s[`${side}Elbow`], s[`${side}Hand`]), LENGTHS.forearm * arm[1]],
    ]
  }).concat([[distance(s.hip, s.shoulder), LENGTHS.torso], [distance(s.shoulder, s.head), LENGTHS.neck]])
}

const BODIES = FIGURES.filter((f): f is BodyFigure => f.view !== 'sketch')
const body = (name: string) => findFigure(name) as BodyFigure
const skeletons = (figure: BodyFigure) => frames(figure).map((f) => solve(figure, f.pose!))

describe.each(BODIES.map((f) => [f.name, f] as const))('%s', (_, figure) => {
  test('the limbs keep their length throughout the whole movement', () => {
    for (const frame of frames(figure)) {
      for (const [actual, expected] of segments(solve(figure, frame.pose!), frame.pose!)) {
        const length = expected * (figure.scale ?? 1)
        // toBeCloseTo(length, 4): the difference is less than 10⁻⁴ / 2.
        if (!(Math.abs(length - actual) < 10 ** -4 / 2)) expect(actual).toBeCloseTo(length, 4)
      }
    }
  })

  test('the anchor and the support points do not move', () => {
    const start = solve(figure, figure.poses[0])
    for (const frame of frames(figure)) {
      const now = solve(figure, frame.pose!)
      const drift = distance(now[figure.anchor], frame.pose!.anchor)
      if (!(drift < 0.001)) expect(drift).toBeLessThan(0.001)
      for (const joint of figure.fixed) {
        const still = distance(now[joint], start[joint]) < 0.5
        if (!still) expect([joint, still]).toEqual([joint, true])
      }
    }
  })

  test('hands and feet reach their contact points', () => {
    for (const frame of frames(figure)) {
      const pose = frame.pose!
      const s = solve(figure, pose)
      const limbs = [
        ['leg', pose.leg, s.nearAnkle], ['farLeg', pose.farLeg, s.farAnkle],
        ['arm', pose.arm, s.nearHand], ['farArm', pose.farArm, s.farHand],
      ] as const
      for (const [name, spec, end] of limbs) {
        if (!spec || Array.isArray(spec) || !('to' in spec)) continue
        const reached = distance(end, spec.to) < 0.5
        if (!reached) expect([name, reached]).toEqual([name, true])
      }
    }
  })
})

describe.each(FIGURES.map((f) => [f.name, f] as const))('%s', (_, figure) => {
  test('nothing leaves the viewBox or goes through the floor, and the framing contains it', () => {
    const box = frameBox(figure)
    for (const frame of frames(figure)) {
      for (const shape of scene(figure, frame)) {
        const points = shape.type === 'line' ? shape.points : [shape.center]
        const margin = (shape.type === 'circle' ? shape.r : 0) + shape.width / 2
        for (const [x, y] of points) {
          const inside = x - margin >= 0 && x + margin <= VIEWBOX.width && y - margin >= 0
          // the area to protect is a mark, not an object: it may stick out below the floor
          const aboveFloor = shape.tone === 'care' || figure.view === 'sketch' ? y + margin <= VIEWBOX.height : y + margin <= FLOOR_Y + 3
          if (!(inside && aboveFloor)) expect([false, shape.tone, Math.round(x), Math.round(y)]).toEqual([true, shape.tone, Math.round(x), Math.round(y)])
          if (shape.tone !== 'floor') {
            // margin of 2: the framing is computed with fewer instants than this test
            if (!(x >= box.x - 2)) expect(x).toBeGreaterThanOrEqual(box.x - 2)
            if (!(x <= box.x + box.width + 2)) expect(x).toBeLessThanOrEqual(box.x + box.width + 2)
            if (!(y >= box.y - 2)) expect(y).toBeGreaterThanOrEqual(box.y - 2)
            if (!(y <= box.y + box.height + 2)) expect(y).toBeLessThanOrEqual(box.y + box.height + 2)
          }
        }
      }
    }
  })

  test('the rhythm is a loop that returns to the start and there are 2 or 3 cues', () => {
    expect(figure.phases[figure.phases.length - 1].to).toBe(0)
    expect(cycleSeconds(figure)).toBeGreaterThan(0)
    for (const phase of figure.phases) expect(figure.poses[phase.to]).toBeDefined()
    expect(figure.poses[figure.still]).toBeDefined()
    expect(figure.cues.length).toBeGreaterThanOrEqual(2)
    expect(figure.cues.length).toBeLessThanOrEqual(3)
  })
})

describe('catalog', () => {
  test('names and aliases are not repeated', () => {
    const keys = FIGURES.flatMap((f) => [f.name, ...f.aliases].map(exerciseKey))
    expect(new Set(keys).size).toBe(keys.length)
  })

  test('the 20 exercises of the first batch, named as in the CSV, find their figure', () => {
    const parsed = parseRoutineCsv(readFileSync('data/rutina-demo.csv', 'utf8'))
    if (!parsed.ok) throw new Error('El CSV de la rutina no se pudo leer')
    const inCsv = new Set(parsed.draft.days.flatMap((d) => d.items.map((i) => i.name)))
    for (const name of FIRST_BATCH) {
      expect(inCsv).toContain(name)
      expect(findFigure(name), name).toBeDefined()
    }
    expect(new Set(FIRST_BATCH.map((n) => findFigure(n))).size).toBe(20)
  })

  test('every main exercise in the CSV has a figure, except for the listed exceptions', () => {
    /** CSV name → why it has no drawing. */
    const EXCEPTIONS: Record<string, string> = {}
    const parsed = parseRoutineCsv(readFileSync('data/rutina-demo.csv', 'utf8'))
    if (!parsed.ok) throw new Error('El CSV de la rutina no se pudo leer')
    const main = [...new Set(parsed.draft.days.flatMap((d) => d.items.map((i) => i.name)))]
    expect(main.length).toBeGreaterThan(90)
    expect(main.filter((name) => !findFigure(name))).toEqual(Object.keys(EXCEPTIONS))
  })

  test('every hand-drawn figure says where it is seen from', () => {
    const sketches = FIGURES.filter((f) => f.view === 'sketch')
    expect(sketches.length).toBeGreaterThan(0)
    for (const figure of sketches) expect([figure.name, figure.viewLabel]).toEqual([figure.name, expect.stringMatching(/^(Visto desde arriba|Visto desde atrás|Primer plano del pie|Primer plano de la muñeca|Primer plano de la planta|De costado y de frente|De costado y desde arriba)$/)])
    expect(findFigure('90/90 transitions')).toMatchObject({ viewLabel: 'Visto desde arriba' })
    expect(findFigure('CARs de tobillo')).toMatchObject({ viewLabel: 'Primer plano del pie' })
  })

  test('close-ups have the same pieces in every pose', () => {
    for (const figure of FIGURES) {
      if (figure.view !== 'sketch') continue
      const shapeOf = (pose: typeof figure.poses[number]) => pose.map((s) => (s.type === 'line' ? `l${s.points.length}` : 'c'))
      for (const pose of figure.poses) expect([figure.name, shapeOf(pose)]).toEqual([figure.name, shapeOf(figure.poses[0])])
    }
  })

  test('the search ignores case and accents, and does not guess', () => {
    expect(findFigure('  box jump AL CAJON ')?.name).toBe('Box Jump al cajón')
    expect(findFigure('Remo invertido con un ejercicio que no existe')).toBeUndefined()
  })

  test('a clarification at the end of the parentheses does not change the exercise', () => {
    expect(findFigure('Leg Extension (rango parcial, sin estrés articular)')).toBe(findFigure('Leg Extension'))
  })

  test('the mandatory cues are there', () => {
    expect(findFigure('Back Squat')?.cues).toContain('Bajá hasta que el muslo quede paralelo al piso. Más abajo, solo sin dolor y con los talones apoyados.')
    expect(findFigure('Box Jump al cajón')?.cues.join(' ')).toMatch(/bajá caminando.*sin impacto.*sprint en bici/is)
    expect(findFigure('Peso muerto convencional')?.cues.join(' ')).toMatch(/si la espalda se redondea, la serie termina/i)
  })

  test('in "Fondos en paralelas" the shoulder goes down to elbow height and no lower', () => {
    const dips = body('Fondos en paralelas')
    for (const s of skeletons(dips)) {
      expect(s.nearShoulder[1]).toBeLessThanOrEqual(s.nearElbow[1] + 0.3)
      expect(s.farShoulder[1]).toBeLessThanOrEqual(s.farElbow[1] + 0.3)
    }
    const bottom = solve(dips, dips.poses[1])
    expect(bottom.nearShoulder[1]).toBeCloseTo(bottom.nearElbow[1], 0)
  })

  test.each(['Peso muerto convencional', 'Peso muerto rumano (RDL)'])('in "%s" the bar stays close to the legs, in front of them', (name) => {
    for (const s of skeletons(body(name))) {
      const bar = s.nearHand
      const gap = Math.min(toSegment(bar, s.nearHip, s.nearKnee), toSegment(bar, s.nearKnee, s.nearAnkle))
      expect(gap).toBeLessThanOrEqual(6)
      const [a, b] = bar[1] < s.nearKnee[1] ? [s.nearHip, s.nearKnee] : [s.nearKnee, s.nearAnkle]
      const legX = a[0] + ((b[0] - a[0]) * (bar[1] - a[1])) / (b[1] - a[1])
      expect(bar[0]).toBeGreaterThan(legX)
    }
  })

  test('in "Peso muerto rumano (RDL)" the bar goes down to just below the knee', () => {
    const rdl = body('Peso muerto rumano (RDL)')
    const bottom = solve(rdl, rdl.poses[rdl.still])
    expect(bottom.nearHand[1] - bottom.nearKnee[1]).toBeGreaterThan(0)
    expect(bottom.nearHand[1] - bottom.nearKnee[1]).toBeLessThan(10)
  })

  test('in "Press militar" the bar does not cover the face', () => {
    const press = body('Press militar')
    const bar = press.gear.find((g) => g.kind === 'bar')!
    for (const s of skeletons(press)) expect(distance(s.head, s.nearHand)).toBeGreaterThan(10 * press.scale! + bar.radius + 1)
  })

  test('in "Leg Extension" the knee works only between 90° and 45° of flexion', () => {
    for (const name of ['Leg Extension rango 90°→45°', 'Extensión de rodilla sentado con banda, rango 90°→45°']) {
      for (const s of skeletons(body(name))) {
        const thigh = Math.atan2(s.nearKnee[1] - s.nearHip[1], s.nearKnee[0] - s.nearHip[0])
        const shin = Math.atan2(s.nearAnkle[1] - s.nearKnee[1], s.nearAnkle[0] - s.nearKnee[0])
        const flexion = ((shin - thigh) * 180) / Math.PI
        expect(flexion).toBeGreaterThanOrEqual(44.9)
        expect(flexion).toBeLessThanOrEqual(90.1)
      }
    }
  })

  test.each([
    'Monster walk lateral con banda', 'Caminata lateral con minibanda en las rodillas', 'Lateral Step-Down', 'Lateral Lunge excéntrico',
    'Estocada lateral con peso corporal y ida corta, pie completo apoyado', 'Elevaciones laterales', 'Cossack Squat',
  ])('in "%s" no knee caves inward', (name) => {
    /** How far the knee sticks out from the hip→ankle line (positive: to the right). */
    const out = (hip: Pt, knee: Pt, ankle: Pt) => knee[0] - (hip[0] + ((ankle[0] - hip[0]) * (knee[1] - hip[1])) / (ankle[1] - hip[1]))
    for (const s of skeletons(body(name))) {
      expect(out(s.nearHip, s.nearKnee, s.nearAnkle)).toBeGreaterThan(-1.5)
      expect(out(s.farHip, s.farKnee, s.farAnkle)).toBeLessThan(1.5)
    }
  })

  const NEW_BATCH = [
    'Trote suave', 'Trote con pausas caminando', 'Caminata suave', 'Caminata rápida', 'Pasadas en cinta inclinada',
    'Pasadas en subida', 'Aceleraciones progresivas en subida', 'Marcha de carrera contra la pared', 'Bici suave',
    'Espinales en banco', 'Crunch en banco declinado con disco en el pecho', 'Crunch en banco declinado con giro',
    'Curl femoral deslizante con toalla en puente',
  ]

  test('the 13 running, walking and accessory exercises find their figure', () => {
    for (const name of NEW_BATCH) expect(findFigure(name)?.name, name).toBe(name)
  })

  /** The foot touches the floor (y = 180) with the ankle or with the toe. */
  const onFloor = (ankle: Pt, toe: Pt) => Math.max(ankle[1], toe[1]) >= 175

  test.each(['Caminata suave', 'Caminata rápida', 'Marcha de carrera contra la pared'])('in "%s" one foot is always on the ground', (name) => {
    for (const s of skeletons(body(name))) expect(onFloor(s.nearAnkle, s.nearToe) || onFloor(s.farAnkle, s.farToe)).toBe(true)
  })

  test('in "Trote suave" there are moments with both feet in the air', () => {
    const flying = skeletons(body('Trote suave')).filter((s) => !onFloor(s.nearAnkle, s.nearToe) && !onFloor(s.farAnkle, s.farToe))
    expect(flying.length).toBeGreaterThan(20)
  })

  test.each(['Pasadas en cinta inclinada', 'Pasadas en subida', 'Aceleraciones progresivas en subida'])('in "%s" neither foot goes through the slope', (name) => {
    /** The surface going uphill: 152 high at x = 120 and it rises 1 for every 4 of advance. */
    const slope = (x: number) => 152 - (x - 120) / 4
    for (const s of skeletons(body(name))) {
      for (const [x, y] of [s.nearAnkle, s.nearToe, s.farAnkle, s.farToe]) expect(y).toBeLessThanOrEqual(slope(x) + 0.5)
    }
  })

  test('in "Curl femoral deslizante con toalla en puente" the hip does not drop', () => {
    const curl = body('Curl femoral deslizante con toalla en puente')
    const start = solve(curl, curl.poses[0]).hip[1]
    for (const s of skeletons(curl)) expect(s.hip[1]).toBeLessThanOrEqual(start + 0.001)
  })

  test('in "Espinales en banco" the torso does not go past the line of the legs or arch', () => {
    const spine = body('Espinales en banco')
    for (const frame of frames(spine)) {
      const s = solve(spine, frame.pose!)
      const angle = (from: Pt, to: Pt) => (Math.atan2(to[0] - from[0], from[1] - to[1]) * 180) / Math.PI
      expect(angle(s.hip, s.shoulder)).toBeGreaterThanOrEqual(angle(s.nearAnkle, s.hip) - 0.5)
      expect(frame.pose!.curve ?? 0).toBeCloseTo(0, 6)
    }
  })

  test('both decline crunches start with the head below the hip', () => {
    for (const name of ['Crunch en banco declinado con disco en el pecho', 'Crunch en banco declinado con giro']) {
      const crunch = body(name)
      const s = solve(crunch, crunch.poses[0])
      expect(s.head[1]).toBeGreaterThan(s.hip[1])
      expect(s.nearAnkle[0]).toBeGreaterThan(s.hip[0])
    }
  })

  const FLAT_BATCH = [
    'Cambios de ritmo', 'Aceleraciones progresivas en llano', 'Pasadas en llano', 'Piques cortos en llano',
    'Carrera intermitente 15-15', 'Caída a posición de freno', 'Pique con cambio de dirección abierto',
  ]

  test('the 7 flat running and braking exercises find their figure', () => {
    for (const name of FLAT_BATCH) expect(findFigure(name)?.name, name).toBe(name)
  })

  test('"Caída a posición de freno" ends with the heels down and no lower than parallel', () => {
    const drop = body('Caída a posición de freno')
    const end = solve(drop, drop.poses[1])
    expect(end.nearAnkle[1]).toBeCloseTo(end.nearToe[1], 4)
    expect(end.farAnkle[1]).toBeCloseTo(end.farToe[1], 4)
    expect(end.nearKnee[0]).toBeLessThanOrEqual(end.nearToe[0])
    for (const s of skeletons(drop)) expect(s.hip[1]).toBeLessThan(s.nearKnee[1])
  })

  test('in "Piques cortos en llano" the torso starts leaning more than in "Pasadas en llano" and straightens up', () => {
    const start = body('Piques cortos en llano')
    const pushing = start.poses[start.still]
    const flying = body('Pasadas en llano').poses[body('Pasadas en llano').still]
    expect(pushing.torso).toBeGreaterThan(flying.torso + 20)
    const last = frames(start).filter((f) => f.text === 'Enderezate de a poco')
    for (const frame of last) expect(frame.pose!.torso).toBeLessThan(20)
  })

  test('in the change of direction the turn is 45° and no sharper', () => {
    const cut = findFigure('Pique con cambio de dirección abierto')!
    expect(cut).toMatchObject({ view: 'sketch', viewLabel: 'Visto desde arriba' })
    if (cut.view !== 'sketch') return
    const route = cut.poses[0][0]
    if (route.type !== 'line') throw new Error('Falta el recorrido')
    const [from, turn, to] = route.points
    const heading = (a: Pt, b: Pt) => (Math.atan2(b[0] - a[0], a[1] - b[1]) * 180) / Math.PI
    expect(heading(turn, to) - heading(from, turn)).toBeCloseTo(45, 4)
  })

  const slopeAt = (x: number) => 152 - (x - 120) / 4

  test.each(['Caminata rápida en cinta inclinada', 'Caminata muy rápida en cinta inclinada'])('in "%s" one foot is always on the belt', (name) => {
    for (const s of skeletons(body(name))) {
      const gaps = [[s.nearAnkle, s.nearToe], [s.farAnkle, s.farToe]].map((foot) => Math.min(...foot.map(([x, y]) => slopeAt(x) - y)))
      expect(Math.min(...gaps)).toBeLessThan(5)
      expect(Math.min(...gaps)).toBeGreaterThan(-0.5)
    }
  })

  test('in "Fondos en paralelas con tronco inclinado" the shoulder does not go below the elbow and the torso leans forward', () => {
    const dips = body('Fondos en paralelas con tronco inclinado')
    for (const s of skeletons(dips)) {
      expect(s.nearShoulder[1]).toBeLessThanOrEqual(s.nearElbow[1] + 0.001)
      expect(s.shoulder[0]).toBeGreaterThan(s.hip[0])
    }
  })

  test('in "Sentadilla goblet profunda en pausa de 5 seg" the hip does go below the knee', () => {
    const squat = body('Sentadilla goblet profunda en pausa de 5 seg')
    const bottom = solve(squat, squat.poses[squat.still])
    expect(bottom.hip[1]).toBeGreaterThan(bottom.nearKnee[1] + 8)
    expect(squat.phases.some((p) => p.seconds === 5)).toBe(true)
  })

  const ALTERNATIVES = [
    'Elíptica suave',
    'CARs de cadera en cuadrupedia y círculos de tobillo sentado',
    'CARs de cadera acostado de lado y alfabeto con el pie',
    'Remo con mancuerna apoyado en un banco inclinado',
    'Estocada reversa con mancuernas',
    'Fondos en paralelas con tronco inclinado',
    'Plancha larga deslizando los antebrazos sobre una toalla',
    'Espinales en el piso (Superman)',
    'Buenos días con barra liviana',
    'Caminata rápida en cinta inclinada',
    'Estiramiento de flexor de cadera de pie con el pie atrás sobre un banco',
    'Sentadilla goblet profunda en pausa de 5 seg',
    'Bici a ritmo de charla, 25 min',
    'Elíptica, 25 min',
    'Elevación de talón unipodal en escalón con toalla bajo los dedos, sin lastre',
    'Step-down frontal desde un cajón de 15 cm',
    'Postura de la mariposa con inclinación',
    'Aductores en posición del niño con las rodillas abiertas',
    'Y-T-W boca abajo en banco con mancuernas livianas',
    'Rotación externa con mancuerna liviana acostado de lado',
    'Press militar con mancuernas sentado',
    'Aducción de cadera acostado apretando una pelota entre las rodillas',
    'Crunch oblicuo en el piso',
    'Elevación de rodillas colgado con giro',
    'Elevación de rodillas colgado',
    'Elevación de piernas acostado en el piso',
    'Curl alterno sentado en banco inclinado',
    'Apertura de pecho acostado sobre un foam roller a lo largo',
    'CARs de cadera en cuadrupedia',
    'Círculos de rodilla en cuadrupedia (fire hydrants)',
    'Marcha con rodillas altas en el lugar',
    'Aceleraciones progresivas en bici',
    'Caminata muy rápida en cinta inclinada',
    'Sentadilla sumo goblet con pausa abajo',
    'Bici muy suave',
    'Half split sentado con la pierna estirada sobre un banco',
    'Estiramiento de isquios acostado con banda, con PAILs/RAILs',
    'Peso muerto con apoyo de los dedos del otro pie (kickstand), sin carga',
    'Peso muerto desde bloques (rack pull)',
    'Peso muerto rumano (RDL), liviano',
    'Fondos en banco con disco sobre las piernas',
    'Crunch en el piso con disco en el pecho',
  ]

  const MORE_NAMES = [
    'Abducción de cadera de pie con banda',
    'Abductores en máquina',
    'Aductores en máquina',
    'Alfabeto con el pie sentado',
    'Aperturas mancuernas plano',
    'Bent Over Reverse Fly (barra liviana o sin discos)',
    'Bici intermitente 15-15',
    'Bicycle Crunch',
    'Bicycle Crunch lento',
    'Bird Dog',
    'Cambios de ritmo en bici',
    'Caminata de maleta con una mancuerna pesada',
    'Círculos amplios de brazos con un palo',
    'Círculos de hombro con el brazo apoyado en la pared',
    'Copenhagen Plank (en colchoneta)',
    'Copenhagen Plank (pie contra la pared)',
    'Crunch en V sentado en banco',
    'Curl barra recta',
    'Curl barra Z',
    'Curl con barra (misma barra)',
    'Curl concentrado banco',
    'Curl cruzado con mancuernas (cross-body)',
    'Curl de bíceps con mancuernas en banco inclinado',
    'Curl inclinado mancuernas',
    'Curl martillo cuerda polea',
    'Curl martillo mancuernas',
    'Curl polea baja',
    'DB Clean & Press',
    'Dead Bug',
    'Dead Bug (en colchoneta)',
    'Dead Bug (lento)',
    'Dead bug con brazos extendidos',
    'Dips banco',
    'Dips en máquina',
    'Dominadas (o jalón polea)',
    'Dominadas o jalón agarre cerrado',
    'Elevación de piernas acostado en banco declinado',
    'Elevación de piernas apoyado en antebrazos (silla romana)',
    'Elevación de rodillas con giro apoyado en antebrazos (silla romana)',
    'Elevación de rodillas hacia un costado acostado en banco declinado',
    'Elevación del dedo gordo con ayuda de la mano',
    'Elevación lateral de pierna acostado de lado',
    'Estiramiento de pectoral contra la pared y colgarse de anillas',
    'Extensión tríceps overhead con banda',
    'Extensión tríceps overhead mancuerna',
    'Extensión tríceps polea',
    'Extensión tríceps polea (cuerda)',
    'Extensión tríceps polea alta (cuerda)',
    'Flexiones explosivas con los empeines apoyados en un banco',
    'Floor Press con barra (en piso)',
    'Fondos en máquina asistida',
    'Glute Bridge con barra (piso)',
    'Glute Bridge con barra en el piso',
    'Hachazo con banda elástica anclada abajo',
    'Hanging Leg Raises con giro',
    'Kickback mancuerna',
    'Landmine Bulgarian Split Squat',
    'Landmine Clean & Press unilateral',
    'Landmine Clean unilateral',
    'Landmine Curl unilateral',
    'Landmine Curl unilateral (un brazo)',
    'Landmine Full Contact Twist',
    'Landmine Full Contact Twist (rápido)',
    'Landmine Meadows Row (un brazo)',
    'Landmine Pallof Press (anti-rotación)',
    'Landmine Press bilateral (ambas manos)',
    'Landmine RDL (mismo peso)',
    'Landmine RDL (Romanian Deadlift)',
    'Landmine Reverse Lunge',
    'Landmine Rotation (Full Contact Twist)',
    'Landmine Rotation (medio)',
    'Landmine Rotation explosiva',
    'Landmine Rotation explosiva (máxima velocidad)',
    'Landmine Single Leg RDL',
    'Landmine Squat',
    'Landmine Squat (sentadilla con landmine)',
    'Landmine Squat to Press (Thruster)',
    'Lanzamiento de balón medicinal en diagonal hacia arriba, con el pie de atrás pivotando',
    'Lanzamiento de balón medicinal por arriba de la cabeza contra la pared',
    'Lateral Bound con pausa',
    'Lateral Bound con pausa (salto lateral)',
    'Lateral Raise polea (un brazo)',
    'Leg Curl acostado',
    'Leg Extension (rango parcial)',
    'Leg Raises tumbado',
    'Levantada explosiva desde un banco con mancuerna al pecho, sin saltar',
    'Masaje de planta con los pulgares y toalla fría',
    'Masaje manual con las dos manos en cada zona',
    'Masaje manual de gemelos con las dos manos',
    'Monster Walks isométrico con banda (si tenés)',
    'Mountain Climbers lentos',
    'Pájaros con mancuernas inclinado sobre un banco',
    'Pallof con banda anclada, unipodal en el piso',
    'Pallof press arrodillado en media altura',
    'Pallof Press con banda',
    'Pallof Press con banda (anti-rotación)',
    'Pallof Press polea',
    'Pelota de lacrosse contra la pared en la espalda alta',
    'Pigeon Pose / movilidad cadera',
    'Pigeon Pose / movilidad cadera en el piso',
    'Plancha con toque de hombro',
    'Plancha frontal',
    'Plank Reach',
    'Prensa inclinada',
    'Press francés barra Z',
    'Press militar mancuernas sentado',
    'Pull-through con banda',
    'Pullover polea',
    'Push press con mancuerna a un brazo',
    'Remo invertido en anillas con los pies elevados',
    'Remo invertido en barra baja o anillas',
    'Remo polea baja (sentado)',
    'Remo polea sentado',
    'Remo unilateral en anillas',
    'Respiración diafragmática en posición del niño',
    'Reverse Fly máquina',
    'Russian Twist (sin peso o con disco)',
    'Russian Twist con disco',
    'Sentadilla a una pierna a un cajón con apoyo en TRX',
    'Sentadilla con peso corporal y pausa de 3 seg',
    'Sentadilla en declinada (tabla de 25°) sin carga',
    'Sentadilla sumo profunda con pausa',
    'Side Plank con elevación pierna',
    'Single Leg RDL mancuerna',
    'Slam rotacional de balón al piso, con el pie de atrás pivotando',
    'Sprints en remoergómetro, sin impacto',
    'Squat Jump (sin peso)',
    'Step Box Jump',
    'Step-Up explosivo (sin salto)',
    'Step-up frontal a un cajón bajo con la rodilla alineada',
    'Step-Up pesado (sin salto)',
    'Toalla enrollada a lo largo de la columna, acostado',
    'Upright Row (misma barra)',
    'Upright Row mancuernas',
    'Wall Sit (cuádriceps isométrico)',
    'Wall Sit isométrico',
    'Woodchoppers polea (arriba-abajo)',
    'Woodchoppers polea alta (arriba-abajo)',
    'Woodchoppers polea baja (abajo-arriba)',
    'Wrist Curl barra',
  ]

  test.each(MORE_NAMES)('%s has a figure', (name) => {
    expect(findFigure(name)).toBeDefined()
  })

  const ALIASES: [alias: string, figure: string][] = [
    ['Bicycle Crunch', 'Bicycle Crunch lento'],
    ['Copenhagen Plank (en colchoneta)', 'Copenhagen Plank (pie contra la pared)'],
    ['Curl barra recta', 'Curl con barra recta de pie'],
    ['Curl con barra (misma barra)', 'Curl con barra recta de pie'],
    ['Curl de bíceps con mancuernas en banco inclinado', 'Curl inclinado mancuernas'],
    ['Curl martillo mancuernas', 'Curl martillo'],
    ['Dead Bug', 'Dead Bug (lento)'],
    ['Dead Bug (en colchoneta)', 'Dead Bug (lento)'],
    ['Dominadas (o jalón polea)', 'Dominadas (lastradas si podés)'],
    ['Extensión tríceps polea (cuerda)', 'Extensión tríceps polea alta (cuerda)'],
    ['Glute Bridge con barra en el piso', 'Glute Bridge con barra (piso)'],
    ['Hachazo con banda elástica anclada abajo', 'Woodchopper con banda elástica anclada abajo'],
    ['Landmine Curl unilateral (un brazo)', 'Landmine Curl unilateral'],
    ['Landmine RDL (Romanian Deadlift)', 'Landmine RDL (mismo peso)'],
    ['Landmine Rotation (Full Contact Twist)', 'Landmine Full Contact Twist'],
    ['Landmine Rotation explosiva (máxima velocidad)', 'Landmine Rotation explosiva'],
    ['Landmine Squat (sentadilla con landmine)', 'Landmine Squat'],
    ['Lateral Bound con pausa (salto lateral)', 'Lateral Bound con pausa'],
    ['Leg Extension (rango parcial)', 'Leg Extension rango 90°→45°'],
    ['Leg Raises tumbado', 'Elevación de piernas acostado en el piso'],
    ['Monster Walks isométrico con banda (si tenés)', 'Monster walk lateral con banda'],
    ['Pallof Press con banda', 'Pallof press con banda anclada'],
    ['Pallof Press con banda (anti-rotación)', 'Pallof press con banda anclada'],
    ['Pallof Press polea', 'Pallof Press'],
    ['Pigeon Pose / movilidad cadera en el piso', 'Pigeon Pose / movilidad cadera'],
    ['Press militar mancuernas sentado', 'Press militar con mancuernas sentado'],
    ['Remo polea sentado', 'Remo polea baja (sentado)'],
    ['Russian Twist (sin peso o con disco)', 'Russian Twist con disco'],
    ['Single Leg RDL mancuerna', 'RDL a una pierna con mancuerna'],
    ['Step-Up pesado (sin salto)', 'Step-up al cajón con mancuernas (rodilla a 90°)'],
    ['Wall Sit (cuádriceps isométrico)', 'Wall Sit isométrico'],
    ['Woodchoppers polea (arriba-abajo)', 'Woodchopper polea alta → baja'],
    ['Woodchoppers polea alta (arriba-abajo)', 'Woodchopper polea alta → baja'],
    ['Woodchoppers polea baja (abajo-arriba)', 'Woodchopper polea baja → alta (explosivo)'],
  ]

  test.each(ALIASES)('%s shows the figure of %s', (alias, figure) => {
    const found = findFigure(figure)
    expect(found?.name).toBe(figure)
    expect(findFigure(alias)).toBe(found)
  })

  test.each(ALTERNATIVES)('the alternative %s has a figure', (name) => {
    expect(findFigure(name)).toBeDefined()
  })

  test('in the rack pull the bar starts from the blocks, at knee height or just below', () => {
    const pull = body('Peso muerto desde bloques (rack pull)')
    const bottom = solve(pull, pull.poses[pull.still])
    const blocks = pull.gear.find((g) => g.kind === 'box')!
    const plate = pull.gear.find((g) => g.kind === 'bar')!
    expect(Math.abs(bottom.nearHand[1] + plate.radius - blocks.y)).toBeLessThan(2)
    expect(bottom.nearHand[1]).toBeGreaterThanOrEqual(bottom.nearKnee[1])
    expect(bottom.nearHand[1]).toBeLessThan(bottom.nearKnee[1] + 8)
  })

  test.each(['Buenos días con barra liviana', 'Peso muerto rumano (RDL), liviano', 'Peso muerto desde bloques (rack pull)', 'Peso muerto con apoyo de los dedos del otro pie (kickstand), sin carga'])(
    'in "%s" the back stays long', (name) => {
      expect(body(name).poses.every((p) => !p.curve)).toBe(true)
    })

  test('in "Sentadilla sumo goblet con pausa abajo" the thigh does not go past parallel', () => {
    for (const s of skeletons(body('Sentadilla sumo goblet con pausa abajo'))) {
      expect(s.hip[1]).toBeLessThanOrEqual(s.nearKnee[1] + 1)
      expect(s.hip[1]).toBeLessThanOrEqual(s.farKnee[1] + 1)
    }
  })

  test('in "Fondos en banco con disco sobre las piernas" the shoulder does not go below the elbow', () => {
    for (const s of skeletons(body('Fondos en banco con disco sobre las piernas'))) {
      expect(s.nearShoulder[1]).toBeLessThanOrEqual(s.nearElbow[1] + 0.001)
    }
  })

  test('the front step-down warns that the knee must not cave inward', () => {
    expect(body('Step-down frontal desde un cajón de 15 cm').cues.join(' ')).toContain('hacia adentro')
  })

  /** Degrees the segment rises from horizontal. */
  const lift = (from: Pt, to: Pt) => (Math.atan2(from[1] - to[1], Math.abs(to[0] - from[0])) * 180) / Math.PI

  test('in "Espinales en el piso (Superman)" the lift is small: arms, chest and legs between 0 and 15 degrees', () => {
    const superman = body('Espinales en el piso (Superman)')
    const parts = (s: Skeleton) => [lift(s.hip, s.shoulder), lift(s.hip, s.nearAnkle), lift(s.nearShoulder, s.nearHand)]
    for (const s of skeletons(superman)) {
      for (const angle of parts(s)) {
        expect(angle).toBeGreaterThan(-0.5)
        expect(angle).toBeLessThanOrEqual(15)
      }
      // the head follows the torso or faces the floor: never thrown back
      expect(lift(s.shoulder, s.head)).toBeLessThanOrEqual(lift(s.hip, s.shoulder) + 0.5)
    }
    for (const angle of parts(solve(superman, superman.poses[superman.still]))) expect(angle).toBeGreaterThanOrEqual(10)
  })

  test('in "Elevación de rodillas colgado" the knees reach hip height and the torso barely moves', () => {
    const raise = body('Elevación de rodillas colgado')
    const top = solve(raise, raise.poses[raise.still])
    expect(Math.abs(top.nearKnee[1] - top.hip[1])).toBeLessThan(4)
    for (const s of skeletons(raise)) {
      expect(s.nearKnee[1]).toBeGreaterThan(s.hip[1] - 4)
      expect(Math.abs(90 - lift(s.hip, s.shoulder))).toBeLessThanOrEqual(7)
    }
  })

  test('the fire hydrants are seen from behind, with the hip level and the knee opening out to the side', () => {
    const hydrants = findFigure('Círculos de rodilla en cuadrupedia (fire hydrants)')!
    if (hydrants.view !== 'sketch') throw new Error('se esperaba un dibujo desde atrás')
    expect(hydrants.viewLabel).toBe('Visto desde atrás')
    const lines = hydrants.poses.map((pose) => pose.flatMap((s) => (s.type === 'line' && s.tone === 'body' ? [s.points] : [])))
    const pelvis = lines.map((pose) => pose.find((p) => p.length === 2 && p[0][1] === p[1][1])!)
    for (const p of pelvis) expect(p).toEqual(pelvis[0])
    const knee = lines.map((pose) => pose.find((p) => p.length === 3)![1])
    expect(knee[hydrants.still][0] - knee[0][0]).toBeGreaterThan(40)
  })

  test('in "Back Squat" the thigh ends up parallel to the floor, no lower', () => {
    const squat = body('Back Squat')
    for (const frame of frames(squat)) {
      const s = solve(squat, frame.pose!)
      expect(s.hip[1]).toBeLessThanOrEqual(s.nearKnee[1] + 0.001)
    }
    const bottom = solve(squat, squat.poses[1])
    expect(bottom.hip[1]).toBeCloseTo(bottom.nearKnee[1], 4)
  })
})
