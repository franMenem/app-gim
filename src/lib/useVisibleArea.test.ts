import { afterEach, describe, expect, test, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { useVisibleArea } from './useVisibleArea'

/** Un `visualViewport` de mentira; `change` cambia sus medidas y avisa, como el navegador. */
function stubViewport(page: number, initial: { height: number; offsetTop?: number; scale?: number }) {
  const listeners: Record<string, () => void> = {}
  const viewport = {
    offsetTop: 0, scale: 1, ...initial,
    addEventListener: (type: string, fn: () => void) => { listeners[type] = fn },
    removeEventListener: vi.fn(),
  }
  vi.stubGlobal('visualViewport', viewport)
  vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(page)
  return { change: (values: Partial<typeof viewport>) => act(() => { Object.assign(viewport, values); listeners.resize() }) }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('useVisibleArea', () => {
  test('sin teclado no fija ninguna medida; con teclado, la que queda visible, y al cerrarlo la suelta', () => {
    const { change } = stubViewport(844, { height: 844 })
    const { result } = renderHook(() => useVisibleArea())
    expect(result.current).toBeUndefined()
    change({ height: 508, offsetTop: 12 })
    expect(result.current).toEqual({ top: 12, height: 508 })
    change({ height: 844, offsetTop: 0 })
    expect(result.current).toBeUndefined()
  })

  test('con la página alejada o acercada no la sigue: agrandar lo de adentro la alejaría más', () => {
    const { change } = stubViewport(500, { height: 500 })
    const { result } = renderHook(() => useVisibleArea())
    change({ height: 1423, scale: 0.35 })
    expect(result.current).toBeUndefined()
    change({ height: 250, scale: 2 })
    expect(result.current).toBeUndefined()
  })
})
