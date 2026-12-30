import { describe, expect, test } from 'vitest'
import { endCut, optionLabels } from './optionLabels'

/* Datos inventados. */
const item = (name: string, block = 'Principal') => ({ name, block })
const shorts = (...items: ReturnType<typeof item>[]) => optionLabels(items).map((l) => l.short)

describe('optionLabels', () => {
  test('un nombre corto queda igual', () => {
    expect(optionLabels([item('Ronda lunar')])).toEqual([{ full: 'Ronda lunar', short: 'Ronda lunar' }])
  })

  test('uno largo se corta por el medio y conserva el entero', () => {
    const name = 'Ronda lunar con cambios de ritmo en la pista del barrio norte'
    expect(optionLabels([item(name)])).toEqual([{ full: name, short: 'Ronda lunar con…el barrio norte' }])
  })

  test('dos distintos que cortados quedan iguales se numeran', () => {
    expect(shorts(
      item('Ronda lunar con cambios de ritmo A en la pista del barrio norte'),
      item('Ronda lunar con cambios de ritmo B en la pista del barrio norte'),
    )).toEqual(['1. Ronda lunar con…el barrio norte', '2. Ronda lunar con…el barrio norte'])
  })

  test('el repetido muestra el bloque, aunque el nombre sea largo', () => {
    const name = 'Ronda lunar con cambios de ritmo en la pista del barrio norte'
    const labels = shorts(item(name, 'Entrada en calor'), item(name))
    expect(labels).toEqual(['Ronda…norte (Entrada en calor)', 'Ronda luna…rio norte (Principal)'])
    expect(labels.every((l) => Array.from(l).length <= 32)).toBe(true)
  })
})

describe('endCut', () => {
  test('si entra justo, queda igual', () => {
    expect(endCut('Ronda lunar', 11)).toBe('Ronda lunar')
  })

  test('si no entra, se corta por el final', () => {
    expect(endCut('Ronda lunar', 10)).toBe('Ronda lun…')
  })

  test('si el corte cae en un espacio, no queda antes de los puntos', () => {
    expect(endCut('Ronda lunar', 7)).toBe('Ronda…')
  })
})
