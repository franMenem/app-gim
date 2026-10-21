import { exerciseKey, formatWeight, parseReps, parseWeight } from './text'

test('exerciseKey normaliza mayúsculas, tildes y espacios', () => {
  expect(exerciseKey('  Press  Inclinado con Mancuernas ')).toBe('press inclinado con mancuernas')
  expect(exerciseKey('Extensión de Tríceps')).toBe(exerciseKey('extension de triceps'))
})
test.each([
  ['5', { kind: 'reps', value: 5 }], ['8-10', { kind: 'reps', value: 8 }], ['6 c/lado', { kind: 'reps', value: 6 }],
  ['10 × 5 seg', { kind: 'reps', value: 10 }], ['30 seg', { kind: 'time', seconds: 30 }],
  ['60 seg c/zona', { kind: 'time', seconds: 60 }], ['2 min', { kind: 'time', seconds: 120 }], ['AMRAP', { kind: 'none' }],
])('parseReps(%s)', (input, expected) => expect(parseReps(input)).toEqual(expected))
test('parseWeight acepta coma y punto', () => {
  expect(parseWeight('72,5')).toBe(72.5); expect(parseWeight('72.5')).toBe(72.5)
  expect(parseWeight(' 80 ')).toBe(80); expect(parseWeight('')).toBeUndefined(); expect(parseWeight('abc')).toBe('invalid')
  expect(parseWeight('-5')).toBe('invalid')
})
test('formatWeight usa coma y no muestra ,0', () => {
  expect(formatWeight(72.5)).toBe('72,5'); expect(formatWeight(80)).toBe('80')
})
