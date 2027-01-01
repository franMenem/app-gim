import { resolveReference } from './references'
import type { SexChoice } from './types'

const resolve = (lines: string[], sex: SexChoice = 'hombres') => resolveReference(lines, sex)
const all = (lines: string[]) => lines.join(' · ')
const full = (lines: string[]) => ({ refText: all(lines) })
const chosen = (refText: string, refFrom?: string) => ({ refText, ...(refFrom ? { refFrom } : {}) })
const pick = (lines: string[], ...options: [string, string?][]) => ({
  refText: all(lines),
  refOptions: options.map(([refText, from]) => ({ refText, ...(from ? { from } : {}) })),
})

test('with no lines there is no reference', () => expect(resolve([])).toEqual({}))

test.each(['3 - 8', 'Hasta 7,5', 'mayor o igual a 3', '< 2,00', '60-90'])('a single range, %s, stays as it is', (line) => {
  expect(resolve([line])).toEqual(chosen(line))
})

test('"Adultos:" is removed', () => expect(resolve(['Adultos: 1 - 1,5'])).toEqual(chosen('1 - 1,5', 'Adultos')))

test('children and adults: the adult one', () => {
  expect(resolve(['Niños: hasta 17', 'Adultos: hasta 20'])).toEqual(chosen('hasta 20', 'Adultos'))
  expect(resolve(['Adultos: 2 - 4', 'Niños: 4 - 7'], 'ninguno')).toEqual(chosen('2 - 4', 'Adultos'))
})

test('"Adultos" with "Hombres" / "Mujeres" below', () => {
  const lines = ['Adultos:', 'Hombres: mayor o igual a 30', 'Mujeres: mayor o igual a 46']
  expect(resolve(lines)).toEqual(chosen('mayor o igual a 30', 'Hombres, Adultos'))
  expect(resolve(lines, 'mujeres')).toEqual(chosen('mayor o igual a 46', 'Mujeres, Adultos'))
  expect(resolve(lines, 'ninguno')).toEqual(full(lines))
})

test('sex and range on the same line', () => {
  const lines = ['Hombres adultos: hasta 41', 'Mujeres adultas: hasta 31']
  expect(resolve(lines)).toEqual(chosen('hasta 41', 'Hombres adultos'))
  expect(resolve(lines, 'mujeres')).toEqual(chosen('hasta 31', 'Mujeres adultas'))
  expect(resolve(['Hombres: hasta 51', 'Mujeres: hasta 37'])).toEqual(chosen('hasta 51', 'Hombres'))
})

test('"Hombres" with ages below, then "Mujeres" and the same ages again', () => {
  const lines = ['Hombres', '20 a 39 años: 2 - 8', 'A partir de 40 años: 3 - 7', 'Mujeres:', '20 a 39 años: 0,1 - 0,5', 'A partir de 40 años: 0,2 - 0,4']
  expect(resolve(lines)).toEqual(pick(lines, ['2 - 8', 'Hombres, 20 a 39 años'], ['3 - 7', 'Hombres, A partir de 40 años']))
  expect(resolve(lines, 'mujeres')).toEqual(pick(lines, ['0,1 - 0,5', 'Mujeres, 20 a 39 años'], ['0,2 - 0,4', 'Mujeres, A partir de 40 años']))
})

test('an age with "Hombres" / "Mujeres" below: a single one with an age asks to choose', () => {
  const lines = ['Edad 20 - 45 años:', 'Hombres: 90 - 500', 'Mujeres: 3 - 30']
  expect(resolve(lines)).toEqual(pick(lines, ['90 - 500', 'Hombres, Edad 20 - 45 años']))
})

test('"Mujeres" with phases and "Hombres" with "Adultos" below', () => {
  const lines = ['Mujeres:', 'Etapa A: 50 - 90', 'Etapa B: 100 - 200', 'Etapa C: 15 - 45', 'Hombres:', 'Adultos: 11 - 44']
  expect(resolve(lines)).toEqual(chosen('11 - 44', 'Hombres, Adultos'))
  expect(resolve(lines, 'mujeres')).toEqual(full(lines))
})

test('phases before the chosen sex, on the same line', () => {
  const lines = ['Mujeres:', 'Etapa previa: 30 - 140', 'Hombres: 12 - 66']
  expect(resolve(lines)).toEqual(chosen('12 - 66', 'Hombres'))
})

test('fasting', () => {
  const lines = ['Adultos: hasta 140 (con ayuno)', 'hasta 160 (sin ayuno)']
  expect(resolve(lines)).toEqual(pick(lines, ['hasta 140', 'Adultos, con ayuno'], ['hasta 160', 'sin ayuno']))
})

test('"Matinal" and "Vespertino"', () => {
  const lines = ['Matinal: 5,0 - 15,0', 'Vespertino: 1,0 - 8,0']
  expect(resolve(lines)).toEqual(pick(lines, ['5,0 - 15,0', 'Matinal'], ['1,0 - 8,0', 'Vespertino']))
})

test('a single range with a condition asks to choose', () => {
  const lines = ['Población adulta', 'Matinal: 8 - 55']
  expect(resolve(lines)).toEqual(pick(lines, ['8 - 55', 'Población adulta, Matinal']))
})

test('a range without a condition next to one with a condition', () => {
  const lines = ['10 - 20', 'Matinal: 5 - 12']
  expect(resolve(lines)).toEqual(pick(lines, ['10 - 20'], ['5 - 12', 'Matinal']))
})

test('only "Mujeres" when "Hombres" was chosen: the full text', () => {
  expect(resolve(['Mujeres: 3 - 9'])).toEqual(full(['Mujeres: 3 - 9']))
})

test('only "Niños": the full text', () => {
  expect(resolve(['Niños: 3 - 9'])).toEqual(full(['Niños: 3 - 9']))
  expect(resolve(['Niños:', '3 - 9'])).toEqual(full(['Niños:', '3 - 9']))
})

test('"Niños" with an unlabeled range below: the full text', () => {
  const lines = ['Niños: hasta 17', 'hasta 20']
  expect(resolve(lines)).toEqual(full(lines))
})

test('if it splits by sex and a range was left without it, the full text', () => {
  const lines = ['Hombres: 3 - 9', '4 - 8']
  expect(resolve(lines)).toEqual(full(lines))
  const header = ['Mujeres:', 'Hombres: 3 - 9', '4 - 8']
  expect(resolve(header)).toEqual(full(header))
})

test('a label applies until another of the same kind', () => {
  const lines = ['Niños:', '1 - 2', 'Adultos:', '3 - 4']
  expect(resolve(lines)).toEqual(chosen('3 - 4', 'Adultos'))
})

test.each([
  [['Tramo uno: menor de 12', 'Tramo dos: 12 - 18', 'Tramo tres: 18 - 90']],
  [['Clase X: Mayor a 27']],
  [['Clase Y: menor a 0,83']],
  [['SIGLA: Hasta 2,7']],
  [['OTRA: hasta 36']],
  [['Según tabla:', 'Cifras de corte: mayor a 80']],
  [['Adultos: hasta 40', 'Umbral del equipo: 9 U/ml']],
  [['Negativo']],
  [['Mayor o igual a 70: normal', '40-69: disminuido']],
  [['hasta 5 (orientativo)']],
])('%j stays whole and is not compared', (lines) => {
  expect(resolve(lines)).toEqual(full(lines))
})

test.each([
  'Hombres y mujeres mayores de 60:', 'Niños y adultos mayores:', 'Adultos e hijos:', 'Mujeres o niñas: 1 - 2', 'Hombres/Mujeres: 1 - 2',
  'Mujeres / niños:', 'Adultos mujeres y niñas:',
])('a compound label, «%s», leaves the full text before groups get discarded', (label) => {
  // below "Niños" and the other sex, whatever was there got discarded
  for (const lines of [[label, '5 - 9'], ['Niños:', label, 'Adultos: 3 - 4'], ['Mujeres:', label, 'Hombres: 3 - 4']]) {
    expect(resolve(lines)).toEqual(full(lines))
    expect(resolve(lines, 'mujeres')).toEqual(full(lines))
  }
})

test("the row's unit may come in the range", () => {
  expect(resolveReference(['Hombres: hasta 41 U/L', 'Mujeres: hasta 31 U/L'], 'hombres', 'U/L')).toEqual(chosen('hasta 41 U/L', 'Hombres'))
})
