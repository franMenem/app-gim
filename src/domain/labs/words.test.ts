import { describe, expect, test } from 'vitest'
import { numberWords } from './words'

describe('numberWords', () => {
  test.each([
    [0, 'cero'], [5, 'cinco'], [16, 'dieciséis'], [21, 'veintiuno'], [31, 'treinta y uno'], [100, 'cien'],
    [101, 'ciento uno'], [500, 'quinientos'], [1000, 'mil'], [6500, 'seis mil quinientos'],
    [21000, 'veintiún mil'], [31000, 'treinta y un mil'], [150000, 'ciento cincuenta mil'],
    [1000000, 'un millón'], [2500000, 'dos millones quinientos mil'],
    [6.5, 'seis coma cinco'], [4.05, 'cuatro coma cero cinco'], [0.98, 'cero coma noventa y ocho'],
    [1234.5, 'mil doscientos treinta y cuatro coma cinco'], [-2, 'menos dos'],
  ])('%s', (value, words) => expect(numberWords(value)).toBe(words))

  test('one that is too big is not written out', () => expect(numberWords(1e12)).toBeUndefined())
})
