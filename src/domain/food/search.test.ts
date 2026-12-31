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

describe('table and custom foods', () => {
  it('have the same shape', () => {
    const [table] = foodOptions([food('pan', 'Pan', { unitName: 'rodaja/rodajas', unitGrams: 25 })], [])
    expect(table).toEqual({ id: 'pan', name: 'Pan', kcal: 100, protein: 5, measure: 'g', origin: 'direct',
      unitName: 'rodaja/rodajas', unitGrams: 25 })
    expect(foodOptions([], [custom()])).toEqual([
      { id: 'c', name: 'Barrita', kcal: 440, measure: 'g', unitName: 'porción/porciones', unitGrams: 30 }])
  })

  it('a custom one that cannot be used is not listed', () => {
    expect(foodOptions([], [custom({ portionGrams: undefined })])).toEqual([])
  })
})

describe('search', () => {
  it('ignores case and accents and splits words on anything that is not a letter or a number', () => {
    expect(search('CAFE')).toEqual(['cafe'])
    expect(search('coca cola')).toEqual(['coca'])
    expect(search('cola, coca')).toEqual(['coca'])
  })

  it('each word is the start of one in the name or in a synonym', () => {
    expect(search('cort')).toEqual(['cafe'])
    expect(search('cortado lec')).toEqual(['cafe'])
    expect(search('eche')).toEqual([])
    expect(search('leche pan')).toEqual([])
  })

  describe('in plural', () => {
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

    it('finds what is in the singular, in the name or in a synonym', () => {
      expect(found('empanadas')).toEqual(['empanada'])
      expect(found('empanadas de carne')).toEqual(['empanada'])
      expect(found('facturas')).toEqual(['factura', 'medialuna'])
      expect(found('huevos')).toEqual(['revueltos', 'duro'])
    })

    it('without the "s" or "es" it has to be the whole word, not its start', () => {
      expect(found('panes')).toEqual(['frances'])
      expect(found('empanas')).toEqual([])
    })

    it('linking words have no plural: half-typed, they do not bring up everything that uses them', () => {
      expect(found('des')).toEqual(['descremada'])
      expect(found('ens')).toEqual(['ensalada'])
      expect(found('as')).toEqual(['asado'])
      expect(found('os')).toEqual(['osobuco'])
      expect(found('las')).toEqual([])
    })
  })

  it('names starting with the query come first, then the rest by name', () => {
    expect(search('leche')).toEqual(['mia', 'leche', 'cafe', 'chocolatada', 'dulce'])
  })

  it('what has been eaten goes first: by day and, on the same day, by when it was logged', () => {
    const entries = [
      entry({ foodId: 'dulce', day: '2026-12-20', createdAt: '2026-12-28T10:00:00.000Z' }),
      entry({ foodId: 'cafe', day: '2026-12-27', createdAt: '2026-12-27T09:00:00.000Z' }),
      entry({ foodId: 'chocolatada', day: '2026-12-27', createdAt: '2026-12-27T20:00:00.000Z' }),
    ]
    expect(search('leche', entries)).toEqual(['chocolatada', 'cafe', 'dulce', 'mia', 'leche'])
    expect(search('', entries)).toEqual(['chocolatada', 'cafe', 'dulce'])
    expect(search('  ', entries)).toEqual(['chocolatada', 'cafe', 'dulce'])
  })

  it('recent foods are the ones from the last 90 days, today included', () => {
    const entries = [
      entry({ foodId: 'cafe', day: '2026-09-30' }), // day 90
      entry({ foodId: 'dulce', day: '2026-09-29' }),
    ]
    expect(ids(recentOptions(entries, options, TODAY))).toEqual(['cafe'])
    expect(recentOptions([], options, TODAY)).toEqual([])
  })

  it('each recent one carries the last amount, only once; the deleted one does not show up', () => {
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

  it('uses the current values, not the logged ones', () => {
    const [recent] = recentOptions([entry({ foodId: 'cafe', kcalPer100: 999, name: 'Viejo' })], options, TODAY)
    expect([recent.name, recent.kcal]).toEqual(['Café con leche', 100])
  })

  it('with a query shows up to 50; with none, every recent one', () => {
    const many = foodOptions(Array.from({ length: 60 }, (_, i) => food(`f${i}`, `Sopa ${i}`)), [])
    const eaten = many.map((o) => entry({ foodId: o.id }))
    expect(searchFoods('sopa', many, [], TODAY)).toHaveLength(50)
    expect(searchFoods('', many, eaten, TODAY)).toHaveLength(60)
  })
})

describe('an already eaten off: food', () => {
  const ID = 'off:7790000000010'
  const old = entry({ foodId: ID, name: 'Nombre viejo', day: '2026-06-01', grams: 60, units: 2, kcalPer100: 400 })
  const recent = entry({ foodId: ID, name: 'Galletitas de ejemplo', day: '2026-12-20', grams: 80, kcalPer100: 450,
    proteinPer100: 7 })

  it('takes name and values from the newest entry and the portion from an old one', () => {
    expect(offEntryOption([old, recent])).toEqual({ id: ID, name: 'Galletitas de ejemplo', kcal: 450, protein: 7,
      measure: 'g', unitName: 'porción/porciones', unitGrams: 30 })
  })

  it('on the same day, the newest is the one logged later', () => {
    const later = { ...recent, name: 'Después', createdAt: '2026-12-20T20:00:00.000Z' }
    expect(offEntryOption([later, recent])?.name).toBe('Después')
  })

  it('with none logged by units it has no portion', () => {
    const option = offEntryOption([recent])
    expect(option).not.toHaveProperty('unitGrams')
    expect(option).not.toHaveProperty('unitName')
  })

  it('a food that is not off: is not built', () => {
    expect(offEntryOption([entry({ foodId: 'c' })])).toBeUndefined()
    expect(offEntryOption([])).toBeUndefined()
  })

  it('there is one option per code; the other entries do not count', () => {
    const other = entry({ foodId: 'off:96385074', name: 'Otro' })
    expect(ids(offOptions([old, other, recent, entry()], []))).toEqual([ID, 'off:96385074'])
  })

  it('is left out when there is a custom ean: food with the same code', () => {
    expect(offOptions([old, recent], [custom({ id: 'ean:7790000000010' })])).toEqual([])
  })

  it('shows up in recents and in search', () => {
    const entries = [old, recent]
    const [found] = searchFoods('galle', [...options, ...offOptions(entries, [])], entries, TODAY)
    expect([found.id, found.last]).toEqual([ID, { grams: 80 }])
    expect(ids(searchFoods('', [...options, ...offOptions(entries, [])], entries, TODAY))).toEqual([ID])
  })
})
