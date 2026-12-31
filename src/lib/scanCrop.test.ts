import { describe, expect, test } from 'vitest'
import { scanCrop } from './scanCrop'

/* The video is seen in a 4:3 frame with `object-cover`: 80% x 40% of what is left in view is read. */
describe('the crop that is read', () => {
  test.each([
    ['vertical 1080x1920', 1080, 1920, { x: 108, y: 798, width: 864, height: 324 }],
    ['horizontal 1920x1080', 1920, 1080, { x: 384, y: 324, width: 1152, height: 432 }],
    ['4:3', 1440, 1080, { x: 144, y: 324, width: 1152, height: 432 }],
  ])('%s', (_, width, height, crop) => expect(scanCrop(width, height)).toEqual(crop))

  test('with no image there is no crop', () => expect(scanCrop(0, 0)).toBeUndefined())
})
