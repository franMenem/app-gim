import { describe, expect, test } from 'vitest'
import { endCut, optionLabels } from './optionLabels'

/* Made-up data. */
const item = (name: string, block = 'Principal') => ({ name, block })
const shorts = (...items: ReturnType<typeof item>[]) => optionLabels(items).map((l) => l.short)

describe('optionLabels', () => {
  test('a short name stays as it is', () => {
    expect(optionLabels([item('Ronda lunar')])).toEqual([{ full: 'Ronda lunar', short: 'Ronda lunar' }])
  })

  test('a long one is cut in the middle and keeps the full one', () => {
    const name = 'Ronda lunar con cambios de ritmo en la pista del barrio norte'
    expect(optionLabels([item(name)])).toEqual([{ full: name, short: 'Ronda lunar con…el barrio norte' }])
  })

  test('two different ones that look the same once cut are numbered', () => {
    expect(shorts(
      item('Ronda lunar con cambios de ritmo A en la pista del barrio norte'),
      item('Ronda lunar con cambios de ritmo B en la pista del barrio norte'),
    )).toEqual(['1. Ronda lunar con…el barrio norte', '2. Ronda lunar con…el barrio norte'])
  })

  test('a repeated one shows the block, even if the name is long', () => {
    const name = 'Ronda lunar con cambios de ritmo en la pista del barrio norte'
    const labels = shorts(item(name, 'Entrada en calor'), item(name))
    expect(labels).toEqual(['Ronda…norte (Entrada en calor)', 'Ronda luna…rio norte (Principal)'])
    expect(labels.every((l) => Array.from(l).length <= 32)).toBe(true)
  })
})

describe('endCut', () => {
  test('if it fits exactly, it stays the same', () => {
    expect(endCut('Ronda lunar', 11)).toBe('Ronda lunar')
  })

  test('if it does not fit, it is cut at the end', () => {
    expect(endCut('Ronda lunar', 10)).toBe('Ronda lun…')
  })

  test('if the cut falls on a space, the space is not left before the ellipsis', () => {
    expect(endCut('Ronda lunar', 7)).toBe('Ronda…')
  })
})
