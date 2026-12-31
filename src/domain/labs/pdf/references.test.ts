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

test('sin líneas no hay referencia', () => expect(resolve([])).toEqual({}))

test.each(['3 - 8', 'Hasta 7,5', 'mayor o igual a 3', '< 2,00', '60-90'])('un solo rango, %s, queda igual', (line) => {
  expect(resolve([line])).toEqual(chosen(line))
})

test('"Adultos:" se quita', () => expect(resolve(['Adultos: 1 - 1,5'])).toEqual(chosen('1 - 1,5', 'Adultos')))

test('niños y adultos: el de adultos', () => {
  expect(resolve(['Niños: hasta 17', 'Adultos: hasta 20'])).toEqual(chosen('hasta 20', 'Adultos'))
  expect(resolve(['Adultos: 2 - 4', 'Niños: 4 - 7'], 'ninguno')).toEqual(chosen('2 - 4', 'Adultos'))
})

test('Adultos y debajo Hombres / Mujeres', () => {
  const lines = ['Adultos:', 'Hombres: mayor o igual a 30', 'Mujeres: mayor o igual a 46']
  expect(resolve(lines)).toEqual(chosen('mayor o igual a 30', 'Hombres, Adultos'))
  expect(resolve(lines, 'mujeres')).toEqual(chosen('mayor o igual a 46', 'Mujeres, Adultos'))
  expect(resolve(lines, 'ninguno')).toEqual(full(lines))
})

test('sexo y rango en la misma línea', () => {
  const lines = ['Hombres adultos: hasta 41', 'Mujeres adultas: hasta 31']
  expect(resolve(lines)).toEqual(chosen('hasta 41', 'Hombres adultos'))
  expect(resolve(lines, 'mujeres')).toEqual(chosen('hasta 31', 'Mujeres adultas'))
  expect(resolve(['Hombres: hasta 51', 'Mujeres: hasta 37'])).toEqual(chosen('hasta 51', 'Hombres'))
})

test('Hombres y debajo edades, Mujeres y otra vez las mismas edades', () => {
  const lines = ['Hombres', '20 a 39 años: 2 - 8', 'A partir de 40 años: 3 - 7', 'Mujeres:', '20 a 39 años: 0,1 - 0,5', 'A partir de 40 años: 0,2 - 0,4']
  expect(resolve(lines)).toEqual(pick(lines, ['2 - 8', 'Hombres, 20 a 39 años'], ['3 - 7', 'Hombres, A partir de 40 años']))
  expect(resolve(lines, 'mujeres')).toEqual(pick(lines, ['0,1 - 0,5', 'Mujeres, 20 a 39 años'], ['0,2 - 0,4', 'Mujeres, A partir de 40 años']))
})

test('una edad y debajo Hombres / Mujeres: uno solo con edad pide elegir', () => {
  const lines = ['Edad 20 - 45 años:', 'Hombres: 90 - 500', 'Mujeres: 3 - 30']
  expect(resolve(lines)).toEqual(pick(lines, ['90 - 500', 'Hombres, Edad 20 - 45 años']))
})

test('Mujeres con fases y Hombres con Adultos debajo', () => {
  const lines = ['Mujeres:', 'Etapa A: 50 - 90', 'Etapa B: 100 - 200', 'Etapa C: 15 - 45', 'Hombres:', 'Adultos: 11 - 44']
  expect(resolve(lines)).toEqual(chosen('11 - 44', 'Hombres, Adultos'))
  expect(resolve(lines, 'mujeres')).toEqual(full(lines))
})

test('fases antes del sexo elegido, en la misma línea', () => {
  const lines = ['Mujeres:', 'Etapa previa: 30 - 140', 'Hombres: 12 - 66']
  expect(resolve(lines)).toEqual(chosen('12 - 66', 'Hombres'))
})

test('ayuno', () => {
  const lines = ['Adultos: hasta 140 (con ayuno)', 'hasta 160 (sin ayuno)']
  expect(resolve(lines)).toEqual(pick(lines, ['hasta 140', 'Adultos, con ayuno'], ['hasta 160', 'sin ayuno']))
})

test('Matinal y Vespertino', () => {
  const lines = ['Matinal: 5,0 - 15,0', 'Vespertino: 1,0 - 8,0']
  expect(resolve(lines)).toEqual(pick(lines, ['5,0 - 15,0', 'Matinal'], ['1,0 - 8,0', 'Vespertino']))
})

test('un solo rango con condición pide elegir', () => {
  const lines = ['Población adulta', 'Matinal: 8 - 55']
  expect(resolve(lines)).toEqual(pick(lines, ['8 - 55', 'Población adulta, Matinal']))
})

test('un rango sin condición junto a otro con condición', () => {
  const lines = ['10 - 20', 'Matinal: 5 - 12']
  expect(resolve(lines)).toEqual(pick(lines, ['10 - 20'], ['5 - 12', 'Matinal']))
})

test('solo Mujeres habiendo elegido Hombres: el texto completo', () => {
  expect(resolve(['Mujeres: 3 - 9'])).toEqual(full(['Mujeres: 3 - 9']))
})

test('solo Niños: el texto completo', () => {
  expect(resolve(['Niños: 3 - 9'])).toEqual(full(['Niños: 3 - 9']))
  expect(resolve(['Niños:', '3 - 9'])).toEqual(full(['Niños:', '3 - 9']))
})

test('Niños y debajo un rango sin rótulo: el texto completo', () => {
  const lines = ['Niños: hasta 17', 'hasta 20']
  expect(resolve(lines)).toEqual(full(lines))
})

test('si separa por sexo y un rango quedó sin ese dato, el texto completo', () => {
  const lines = ['Hombres: 3 - 9', '4 - 8']
  expect(resolve(lines)).toEqual(full(lines))
  const header = ['Mujeres:', 'Hombres: 3 - 9', '4 - 8']
  expect(resolve(header)).toEqual(full(header))
})

test('un rótulo vale hasta otro de la misma clase', () => {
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
])('%j queda completo y sin comparar', (lines) => {
  expect(resolve(lines)).toEqual(full(lines))
})

test.each([
  'Hombres y mujeres mayores de 60:', 'Niños y adultos mayores:', 'Adultos e hijos:', 'Mujeres o niñas: 1 - 2', 'Hombres/Mujeres: 1 - 2',
  'Mujeres / niños:', 'Adultos mujeres y niñas:',
])('un rótulo compuesto, «%s», deja el texto completo antes de descartar grupos', (label) => {
  // debajo de "Niños" y del otro sexo, lo que hubiera quedaba descartado
  for (const lines of [[label, '5 - 9'], ['Niños:', label, 'Adultos: 3 - 4'], ['Mujeres:', label, 'Hombres: 3 - 4']]) {
    expect(resolve(lines)).toEqual(full(lines))
    expect(resolve(lines, 'mujeres')).toEqual(full(lines))
  }
})

test('la unidad del renglón puede venir en el rango', () => {
  expect(resolveReference(['Hombres: hasta 41 U/L', 'Mujeres: hasta 31 U/L'], 'hombres', 'U/L')).toEqual(chosen('hasta 41 U/L', 'Hombres'))
})
