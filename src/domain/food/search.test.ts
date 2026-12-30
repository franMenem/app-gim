import { foodOptions, offEntryOption, offOptions, recentOptions, searchFoods } from './search'
import { custom, entry, food } from './testFixtures'

const TODAY = '2026-12-28'
const options = foodOptions(
  [
    food('coca', 'Coca-Cola', { measure: 'ml' }),
    food('cafe', 'Café con leche', { synonyms: ['cortado'] }),
    food('dulce', 'Dulce de leche'),
    food('leche', 'Leche entera'),
    food('chocolatada', 'Chocolatada, leche'),
  ],
  [custom({ id: 'mia', name: 'Leche de la marca' })],
)
const ids = (list: { id: string }[]) => list.map((o) => o.id)
const search = (query: string, entries = [] as ReturnType<typeof entry>[]) => ids(searchFoods(query, options, entries, TODAY))

describe('alimentos de la tabla y propios', () => {
  it('tienen la misma forma', () => {
    const [table] = foodOptions([food('pan', 'Pan', { unitName: 'rodaja/rodajas', unitGrams: 25 })], [])
    expect(table).toEqual({ id: 'pan', name: 'Pan', kcal: 100, protein: 5, measure: 'g', origin: 'direct',
      unitName: 'rodaja/rodajas', unitGrams: 25 })
    expect(foodOptions([], [custom()])).toEqual([
      { id: 'c', name: 'Barrita', kcal: 440, measure: 'g', unitName: 'porción/porciones', unitGrams: 30 }])
  })

  it('un propio que no se puede usar no aparece', () => {
    expect(foodOptions([], [custom({ portionGrams: undefined })])).toEqual([])
  })
})

describe('buscar', () => {
  it('no distingue mayúsculas ni tildes y separa palabras por lo que no sea letra o número', () => {
    expect(search('CAFE')).toEqual(['cafe'])
    expect(search('coca cola')).toEqual(['coca'])
    expect(search('cola, coca')).toEqual(['coca'])
  })

  it('cada palabra es el comienzo de una del nombre o de un sinónimo', () => {
    expect(search('cort')).toEqual(['cafe'])
    expect(search('cortado lec')).toEqual(['cafe'])
    expect(search('eche')).toEqual([])
    expect(search('leche pan')).toEqual([])
  })

  describe('en plural', () => {
    const plurals = foodOptions([
      food('empanada', 'Empanada de carne'),
      food('factura', 'Factura con crema', { synonyms: ['vigilante'] }),
      food('medialuna', 'Medialuna', { synonyms: ['factura'] }),
      food('duro', 'Huevo duro'),
      food('revueltos', 'Huevos revueltos'),
      food('frances', 'Pan francés'),
      food('panceta', 'Panceta'),
      food('asado', 'Asado a la olla en salsa'),
      food('descremada', 'Leche descremada'),
      food('ensalada', 'Ensalada'),
      food('osobuco', 'Osobuco o similar'),
    ], [])
    const found = (query: string) => ids(searchFoods(query, plurals, [], TODAY))

    it('encuentra lo que está en singular, en el nombre o en un sinónimo', () => {
      expect(found('empanadas')).toEqual(['empanada'])
      expect(found('empanadas de carne')).toEqual(['empanada'])
      expect(found('facturas')).toEqual(['factura', 'medialuna'])
      expect(found('huevos')).toEqual(['revueltos', 'duro'])
    })

    it('sin la "s" o "es" tiene que ser la palabra entera, no su comienzo', () => {
      expect(found('panes')).toEqual(['frances'])
      expect(found('empanas')).toEqual([])
    })

    it('las palabras de enlace no tienen plural: a medio escribir no traen todo lo que las usa', () => {
      expect(found('des')).toEqual(['descremada'])
      expect(found('ens')).toEqual(['ensalada'])
      expect(found('as')).toEqual(['asado'])
      expect(found('os')).toEqual(['osobuco'])
      expect(found('las')).toEqual([])
    })
  })

  it('primero los nombres que empiezan con lo escrito, después el resto por nombre', () => {
    expect(search('leche')).toEqual(['mia', 'leche', 'cafe', 'chocolatada', 'dulce'])
  })

  it('lo comido va antes: por día y, a igual día, por cuándo se anotó', () => {
    const entries = [
      entry({ foodId: 'dulce', day: '2026-12-20', createdAt: '2026-12-28T10:00:00.000Z' }),
      entry({ foodId: 'cafe', day: '2026-12-27', createdAt: '2026-12-27T09:00:00.000Z' }),
      entry({ foodId: 'chocolatada', day: '2026-12-27', createdAt: '2026-12-27T20:00:00.000Z' }),
    ]
    expect(search('leche', entries)).toEqual(['chocolatada', 'cafe', 'dulce', 'mia', 'leche'])
    expect(search('', entries)).toEqual(['chocolatada', 'cafe', 'dulce'])
    expect(search('  ', entries)).toEqual(['chocolatada', 'cafe', 'dulce'])
  })

  it('los recientes son de los últimos 90 días, hoy incluido', () => {
    const entries = [
      entry({ foodId: 'cafe', day: '2026-09-30' }), // el día 90
      entry({ foodId: 'dulce', day: '2026-09-29' }),
    ]
    expect(ids(recentOptions(entries, options, TODAY))).toEqual(['cafe'])
    expect(recentOptions([], options, TODAY)).toEqual([])
  })

  it('cada reciente trae la última cantidad, una sola vez; el borrado no aparece', () => {
    const entries = [
      entry({ foodId: 'cafe', day: '2026-12-26', grams: 50 }),
      entry({ foodId: 'cafe', day: '2026-12-27', grams: 60, units: 2, unitName: 'taza/tazas' }),
      entry({ foodId: 'borrado', day: '2026-12-27' }),
    ]
    const recent = recentOptions(entries, options, TODAY)
    expect(ids(recent)).toEqual(['cafe'])
    expect(recent[0].last).toEqual({ grams: 60, units: 2 })
    expect(searchFoods('cafe', options, entries, TODAY)[0].last).toEqual({ grams: 60, units: 2 })
  })

  it('usa los valores actuales, no los anotados', () => {
    const [recent] = recentOptions([entry({ foodId: 'cafe', kcalPer100: 999, name: 'Viejo' })], options, TODAY)
    expect([recent.name, recent.kcal]).toEqual(['Café con leche', 100])
  })

  it('con algo escrito muestra hasta 50; sin nada, todos los recientes', () => {
    const many = foodOptions(Array.from({ length: 60 }, (_, i) => food(`f${i}`, `Sopa ${i}`)), [])
    const eaten = many.map((o) => entry({ foodId: o.id }))
    expect(searchFoods('sopa', many, [], TODAY)).toHaveLength(50)
    expect(searchFoods('', many, eaten, TODAY)).toHaveLength(60)
  })
})

describe('un off: ya comido', () => {
  const ID = 'off:7790000000010'
  const old = entry({ foodId: ID, name: 'Nombre viejo', day: '2026-06-01', grams: 60, units: 2, kcalPer100: 400 })
  const recent = entry({ foodId: ID, name: 'Galletitas de ejemplo', day: '2026-12-20', grams: 80, kcalPer100: 450,
    proteinPer100: 7 })

  it('toma nombre y valores de la más nueva y la porción de una vieja', () => {
    expect(offEntryOption([old, recent])).toEqual({ id: ID, name: 'Galletitas de ejemplo', kcal: 450, protein: 7,
      measure: 'g', unitName: 'porción/porciones', unitGrams: 30 })
  })

  it('a igual día, la más nueva es la anotada después', () => {
    const later = { ...recent, name: 'Después', createdAt: '2026-12-20T20:00:00.000Z' }
    expect(offEntryOption([later, recent])?.name).toBe('Después')
  })

  it('sin ninguna por unidades no tiene porción', () => {
    const option = offEntryOption([recent])
    expect(option).not.toHaveProperty('unitGrams')
    expect(option).not.toHaveProperty('unitName')
  })

  it('un alimento que no es off: no se arma', () => {
    expect(offEntryOption([entry({ foodId: 'c' })])).toBeUndefined()
    expect(offEntryOption([])).toBeUndefined()
  })

  it('hay una opción por código; las demás anotaciones no cuentan', () => {
    const other = entry({ foodId: 'off:96385074', name: 'Otro' })
    expect(ids(offOptions([old, other, recent, entry()], []))).toEqual([ID, 'off:96385074'])
  })

  it('con un ean: propio del mismo código no está', () => {
    expect(offOptions([old, recent], [custom({ id: 'ean:7790000000010' })])).toEqual([])
  })

  it('sale en recientes y en la búsqueda', () => {
    const entries = [old, recent]
    const [found] = searchFoods('galle', [...options, ...offOptions(entries, [])], entries, TODAY)
    expect([found.id, found.last]).toEqual([ID, { grams: 80 }])
    expect(ids(searchFoods('', [...options, ...offOptions(entries, [])], entries, TODAY))).toEqual([ID])
  })
})
