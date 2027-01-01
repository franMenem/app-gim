import { exerciseKey, formatWeight, parseReps, parseWeight } from './text'

test('exerciseKey normalizes case, accents and spaces', () => {
  expect(exerciseKey('  Press  Inclinado con Mancuernas ')).toBe('press inclinado con mancuernas')
  expect(exerciseKey('Extensión de Tríceps')).toBe(exerciseKey('extension de triceps'))
})
test.each([
  ['5', { kind: 'reps', value: 5 }], ['8-10', { kind: 'reps', value: 8 }], ['6 c/lado', { kind: 'reps', value: 6 }],
  ['10 × 5 seg', { kind: 'reps', value: 10 }], ['30 seg', { kind: 'time', seconds: 30 }],
  ['60 seg c/zona', { kind: 'time', seconds: 60 }], ['2 min', { kind: 'time', seconds: 120 }], ['AMRAP', { kind: 'none' }],
  ['20-25 seg c/lado', { kind: 'time', seconds: 20 }], ['30 segundos', { kind: 'time', seconds: 30 }],
  ['2 minutos', { kind: 'time', seconds: 120 }], ['45 s', { kind: 'time', seconds: 45 }], ['40 - 60 seg', { kind: 'time', seconds: 40 }],
  ['30seg', { kind: 'time', seconds: 30 }], ['1 minuto', { kind: 'time', seconds: 60 }],
  ['8 series', { kind: 'reps', value: 8 }], ['10 sets', { kind: 'reps', value: 10 }], ['8-10', { kind: 'reps', value: 8 }],
  ['12 mini bandas', { kind: 'reps', value: 12 }],
])('parseReps(%s)', (input, expected) => expect(parseReps(input)).toEqual(expected))
test('parseWeight accepts a comma and a dot', () => {
  expect(parseWeight('72,5')).toBe(72.5); expect(parseWeight('72.5')).toBe(72.5)
  expect(parseWeight(' 80 ')).toBe(80); expect(parseWeight('')).toBeUndefined(); expect(parseWeight('abc')).toBe('invalid')
  expect(parseWeight('-5')).toBe('invalid')
})
test('parseWeight tolerates a comma or a dot without decimals ("72," is 72)', () => {
  expect(parseWeight('72,')).toBe(72); expect(parseWeight('72.')).toBe(72); expect(parseWeight(' 72, ')).toBe(72)
  expect(parseWeight(',5')).toBe('invalid'); expect(parseWeight(',')).toBe('invalid'); expect(parseWeight('7,2,1')).toBe('invalid')
})
test('formatWeight uses a comma and does not show ,0', () => {
  expect(formatWeight(72.5)).toBe('72,5'); expect(formatWeight(80)).toBe('80')
})
