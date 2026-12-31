import { groupOptions, moveStep, nextGroupKey, regroup, REST_PRESETS, type GroupChoice } from './editing'
import type { RoutineItem } from './types'

function item(id: string, extra: Partial<RoutineItem> = {}): RoutineItem {
  return {
    id, dayId: 'd1', position: 0, block: 'Fuerza', name: `Ejercicio ${id}`, sets: 3, reps: '5', alternatives: [],
    createdAt: '2026-10-01T00:00:00.000Z', updatedAt: '2026-10-01T00:00:00.000Z', ...extra,
  }
}

/** Builds a day with positions 0..n-1 in the order received. */
const day = (...items: RoutineItem[]) => items.map((it, position) => ({ ...it, position }))

/** Applies a move the way the repository does (`moveItem`) and returns the resulting ids with their group. */
function applyMove(items: RoutineItem[], id: string, direction: -1 | 1): string[] | undefined {
  const move = moveStep(items, id, direction)
  if (!move) return undefined
  const others = items.filter((i) => i.id !== id)
  const moved = items.find((i) => i.id === id)!
  const result = [...others.slice(0, move.toPosition), moved, ...others.slice(move.toPosition)]
  return result.map((i) => (i.id === id && move.clearGroup ? `${i.id}(suelto)` : i.id))
}

describe('moveStep', () => {
  test('mueve un ejercicio suelto una posición dentro de su bloque', () => {
    const items = day(item('a'), item('b'), item('c'))
    expect(applyMove(items, 'b', -1)).toEqual(['b', 'a', 'c'])
    expect(applyMove(items, 'b', 1)).toEqual(['a', 'c', 'b'])
  })

  test('no se mueve más allá del borde del día ni del bloque', () => {
    const items = day(item('a'), item('b', { block: 'Accesorios' }), item('c', { block: 'Accesorios' }))
    expect(moveStep(items, 'a', -1)).toBeUndefined()
    expect(moveStep(items, 'a', 1)).toBeUndefined() // the neighbor belongs to another block
    expect(moveStep(items, 'b', -1)).toBeUndefined()
    expect(moveStep(items, 'c', 1)).toBeUndefined()
    expect(applyMove(items, 'c', -1)).toEqual(['a', 'c', 'b'])
  })

  test('dentro de un mismo grupo es un intercambio simple y el grupo se conserva', () => {
    const items = day(item('a1', { groupKey: 'A' }), item('a2', { groupKey: 'A' }), item('x'))
    expect(moveStep(items, 'a2', -1)).toEqual({ toPosition: 0, clearGroup: false })
  })

  test('un ejercicio suelto salta el grupo completo en lugar de quedar en el medio', () => {
    const items = day(item('x'), item('a1', { groupKey: 'A' }), item('a2', { groupKey: 'A' }), item('y'))
    expect(applyMove(items, 'x', 1)).toEqual(['a1', 'a2', 'x', 'y'])
    expect(applyMove(items, 'y', -1)).toEqual(['x', 'y', 'a1', 'a2'])
  })

  test('un ejercicio que sale del borde de su grupo queda suelto y el grupo no se parte', () => {
    const items = day(item('x'), item('a1', { groupKey: 'A' }), item('a2', { groupKey: 'A' }), item('y'))
    expect(applyMove(items, 'a2', 1)).toEqual(['x', 'a1', 'y', 'a2(suelto)'])
    expect(applyMove(items, 'a1', -1)).toEqual(['a1(suelto)', 'x', 'a2', 'y'])
  })

  test('un ejercicio de un grupo sin compañeros no queda suelto al moverse', () => {
    const items = day(item('x'), item('a1', { groupKey: 'A' }))
    expect(moveStep(items, 'a1', -1)).toEqual({ toPosition: 0, clearGroup: false })
  })

  test('pasar de un grupo a otro salta el grupo vecino y deja el propio', () => {
    const items = day(item('a1', { groupKey: 'A' }), item('a2', { groupKey: 'A' }), item('b1', { groupKey: 'B' }), item('b2', { groupKey: 'B' }))
    expect(applyMove(items, 'a2', 1)).toEqual(['a1', 'b1', 'b2', 'a2(suelto)'])
  })
})

describe('regroup', () => {
  const items = day(
    item('x'),
    item('a1', { groupKey: 'A' }),
    item('a2', { groupKey: 'A' }),
    item('a3', { groupKey: 'A' }),
    item('y', { block: 'Accesorios' }),
    item('b1', { groupKey: 'B', block: 'Accesorios' }),
    item('b2', { groupKey: 'B', block: 'Accesorios' }),
  )
  const choose = (id: string, choice: GroupChoice) => regroup(items, id, choice)

  test('pasar a un grupo existente toma su bloque y se coloca pegado al último del grupo', () => {
    expect(choose('x', { kind: 'group', key: 'A' })).toEqual({ groupKey: 'A', block: 'Fuerza', toPosition: 3 })
    expect(choose('x', { kind: 'group', key: 'B' })).toEqual({ groupKey: 'B', block: 'Accesorios', toPosition: 6 })
  })

  test('elegir el grupo que ya tiene no cambia nada', () => {
    expect(choose('a2', { kind: 'group', key: 'A' })).toEqual({ groupKey: 'A', block: 'Fuerza' })
  })

  test('pasar a suelto: en el borde se queda donde está, en el medio sale del grupo', () => {
    expect(choose('a1', { kind: 'loose' })).toEqual({ block: 'Fuerza' })
    expect(choose('a3', { kind: 'loose' })).toEqual({ block: 'Fuerza' })
    expect(choose('a2', { kind: 'loose' })).toEqual({ block: 'Fuerza', toPosition: 3 })
  })

  test('un grupo nuevo usa la primera letra libre y, si venía del medio de un grupo, sale de él', () => {
    expect(choose('x', { kind: 'new' })).toEqual({ groupKey: 'C', block: 'Fuerza' })
    expect(choose('a2', { kind: 'new' })).toEqual({ groupKey: 'C', block: 'Fuerza', toPosition: 3 })
  })

  test('pasar de un grupo a otro mueve el ejercicio junto al nuevo y no parte el anterior', () => {
    expect(choose('a2', { kind: 'group', key: 'B' })).toEqual({ groupKey: 'B', block: 'Accesorios', toPosition: 6 })
  })

  test('un grupo con una sola clave y sin otros ejercicios se trata como grupo nuevo', () => {
    expect(regroup(day(item('x'), item('y')), 'x', { kind: 'group', key: 'Z' })).toEqual({ groupKey: 'Z', block: 'Fuerza' })
  })
})

describe('nextGroupKey', () => {
  test('devuelve la primera letra que el día no usa', () => {
    expect(nextGroupKey(day(item('x')))).toBe('A')
    expect(nextGroupKey(day(item('a', { groupKey: 'A' }), item('c', { groupKey: 'C' })))).toBe('B')
  })

  test('cuando se acaban las letras sigue con A2, B2…', () => {
    const all = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((k) => item(`i${k}`, { groupKey: k }))
    expect(nextGroupKey(day(...all))).toBe('A2')
  })
})

describe('groupOptions', () => {
  test('ofrece suelto, los grupos del día con sus compañeros (par si quedan dos, superserie si son más) y un grupo nuevo', () => {
    const items = day(
      item('a1', { name: 'Back Squat', groupKey: 'A' }),
      item('a2', { name: 'Box Jump', groupKey: 'A' }),
      item('b1', { name: 'Press', groupKey: 'B' }),
      item('b2', { name: 'Remo', groupKey: 'B' }),
      item('b3', { name: 'Curl', groupKey: 'B' }),
      item('x', { name: 'Plancha' }),
    )
    expect(groupOptions(items, 'x')).toEqual([
      { value: 'loose', label: 'Suelto', short: 'Suelto' },
      { value: 'group:A', label: 'Superserie A (con Back Squat y Box Jump)', short: 'Grupo A: Back Squat y Box Jump' },
      { value: 'group:B', label: 'Superserie B (con Press, Remo y Curl)', short: 'Grupo B: Press, Remo y Curl' },
      { value: 'new', label: 'Nuevo grupo', short: 'Nuevo grupo' },
    ])
  })

  test('para un ejercicio de un par nombra solo a los otros; sin compañeros dice que está solo', () => {
    const items = day(item('a1', { name: 'Back Squat', groupKey: 'A' }), item('a2', { name: 'Box Jump', groupKey: 'A' }), item('s', { name: 'Solo', groupKey: 'S' }))
    expect(groupOptions(items, 'a1').map((o) => o.label)).toEqual(['Suelto', 'Par A (con Box Jump)', 'Par S (con Solo)', 'Nuevo grupo'])
    expect(groupOptions(items, 's').map((o) => o.label)).toEqual(['Suelto', 'Superserie A (con Back Squat y Box Jump)', 'Grupo S (sin otros ejercicios)', 'Nuevo grupo'])
  })

  /** The short text of the first group, seen from a standalone exercise that is at the end. */
  const shortOf = (key: string, ...names: string[]) =>
    groupOptions(day(...names.map((name, i) => item(`m${i}`, { name, groupKey: key })), item('x')), 'x')[1].short

  const lunge = 'Ronda lunar con cambios de ritmo en la pista del barrio norte'
  const squat = 'Sentadilla búlgara con mancuernas'
  const bench = 'Press inclinado con agarre cerrado'

  test('el corto es el texto entero si entra en 32 caracteres', () => {
    expect(shortOf('A', 'Remo alto')).toBe('Par A (con Remo alto)')
  })

  test('el corto de un grupo largo pone la clave primero y corta los nombres para llegar a 32', () => {
    expect(shortOf('C', lunge)).toBe('Grupo C: Ronda lunar con cambio…')
    expect(shortOf('A', squat, bench)).toBe('Grupo A: Sentadill… y Press inc…')
    expect(shortOf('A', 'Remo', bench)).toBe('Grupo A: Remo y Press inclinado…')
    expect(shortOf('A', bench, 'Remo')).toBe('Grupo A: Press inclinado… y Remo')
    expect(shortOf('A', squat, 'Remo', 'Curl')).toBe('Grupo A: Sentadilla búl… y 2 más')
  })

  test('sin otros ejercicios y con una clave larga, la clave se corta', () => {
    const items = day(item('s', { groupKey: 'Circuito de movilidad' }))
    expect(groupOptions(items, 's')[1]).toEqual({
      value: 'group:Circuito de movilidad',
      label: 'Grupo Circuito de movilidad (sin otros ejercicios)',
      short: 'Grupo Circ…dad (sin otros)',
    })
  })

  test('dos claves largas que cortadas quedan iguales llevan un número', () => {
    const items = day(
      item('a', { name: 'Remo alto', groupKey: 'Circuito de movilidad' }),
      item('b', { name: 'Remo alto', groupKey: 'Circuito de velocidad' }),
      item('x'),
    )
    expect(groupOptions(items, 'x').map((o) => o.short)).toEqual([
      'Suelto', '1. Grupo Circ…dad: Remo alto', '2. Grupo Circ…dad: Remo alto', 'Nuevo grupo',
    ])
  })
})

test('los descansos rápidos son los de la pantalla aprobada', () => {
  expect(REST_PRESETS).toEqual([20, 45, 60, 90, 120, 180])
})
