import { describe, expect, test } from 'vitest'
import { scanCrop } from './scanCrop'

/* El video se ve en un marco 4:3 con `object-cover`: se lee el 80 % x 40 % de lo que queda a la vista. */
describe('recorte que se lee', () => {
  test.each([
    ['vertical 1080x1920', 1080, 1920, { x: 108, y: 798, width: 864, height: 324 }],
    ['horizontal 1920x1080', 1920, 1080, { x: 384, y: 324, width: 1152, height: 432 }],
    ['4:3', 1440, 1080, { x: 144, y: 324, width: 1152, height: 432 }],
  ])('%s', (_, width, height, crop) => expect(scanCrop(width, height)).toEqual(crop))

  test('sin imagen no hay recorte', () => expect(scanCrop(0, 0)).toBeUndefined())
})
