import { useEffect, useState, type CSSProperties } from 'react'

/**
 * Area the iPhone leaves visible (without the keyboard). If the browser does not report it, the sheet uses the whole
 * screen. Sheets with fields are anchored to the top of that area, so the keyboard never covers "Guardar".
 */
export function useVisibleArea(): CSSProperties | undefined {
  const read = (): CSSProperties | undefined => {
    const viewport = typeof window === 'undefined' ? undefined : window.visualViewport
    return viewport ? { top: viewport.offsetTop, height: viewport.height } : undefined
  }
  const [area, setArea] = useState(read)
  useEffect(() => {
    const viewport = window.visualViewport
    if (!viewport) return
    const update = () => setArea(read())
    viewport.addEventListener('resize', update)
    viewport.addEventListener('scroll', update)
    update()
    return () => {
      viewport.removeEventListener('resize', update)
      viewport.removeEventListener('scroll', update)
    }
  }, [])
  return area
}

/**
 * The on-screen keyboard is open: it shrinks what is visible but not the page. Thanks to the scale, pinch zoom does not
 * count. It is read while rendering; whoever uses `useVisibleArea` re-renders when it changes.
 */
export function keyboardOpen(): boolean {
  const viewport = window.visualViewport
  return !!viewport && document.documentElement.clientHeight - viewport.height * viewport.scale > 120
}
