import { textKey, unitKey } from './keys'

test('textKey ignores case, accents and spaces', () => {
  expect(textKey('  Ácido Úrico ')).toBe(textKey('acidourico'))
  expect(textKey('No  detectable')).toBe(textKey('NODETECTABLE'))
  expect(textKey(undefined)).toBe('')
})

test.each([
  ['mg/dl', 'mg/dL'], ['g/l', 'g/L'], ['UI/ml', 'UI/mL'], [' mg / dL ', 'mg/dL'], ['MG/DL', 'mg/dl'],
  ['ug/dL', 'µg/dL'], ['mcg/dL', 'µg/dL'], ['ug/dL', 'μg/dL'], ['µg/dL', 'μg/dL'], ['mcg/dL', 'μg/dL'],
  ['µUI/mL', 'uUI/mL'], ['µUI/mL', 'mcUI/mL'], ['μUI/mL', 'µUI/ml'], ['µIU/mL', 'uUI/mL'],
  ['µL', 'uL'], ['µmol/L', 'umol/L'], ['μmol/L', 'mcmol/L'], ['µmol/L', 'μmol/L'], ['mcg/L', 'ug/L'], ['μL', 'µL'], ['10³/µL', '10³/uL'], ['/mm3', '/mm³'], ['IU/L', 'UI/L'], ['mIU/L', 'mUI/L'],
  ['gr/dl', 'g/dL'], ['GR/L', 'g/L'], ['Gr/L', 'g/l'], ['gr', 'g'], ['gr%', 'g%'], ['mg/gr', 'mg/g'],
])('same units: %s and %s', (a, b) => expect(unitKey(a)).toBe(unitKey(b)))

test.each([
  ['G/L', 'g/L'], ['GR/L', 'G/L'], ['gr/L', 'G/L'], ['kgr', 'kg'], ['G/l', 'g/l'], ['MU/L', 'mU/L'], ['MUI/mL', 'mUI/mL'], ['MIU/mL', 'mIU/mL'], ['MUI/mL', 'mui/ml'],
  ['mg/dL', 'g/dL'], ['µg/dL', 'mg/dL'], ['mmol/L', 'µmol/L'], ['mmol/L', 'mcmol/L'], ['mol/L', 'umol/L'], ['nmol/L', 'µmol/L'], ['%', '/mm³'], ['10^3/µL', '10³/µL'],
])('different units: %s and %s', (a, b) => expect(unitKey(a)).not.toBe(unitKey(b)))

test('a missing or empty unit gives an empty string', () => {
  expect(unitKey(undefined)).toBe('')
  expect(unitKey('   ')).toBe('')
})
