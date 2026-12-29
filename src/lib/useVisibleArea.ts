import { useEffect, useState, type CSSProperties } from 'react'

/**
 * Área que el iPhone deja visible (sin el teclado). Si el navegador no la informa, la hoja usa toda la pantalla.
 * Las hojas con campos se anclan arriba de esa área, así el teclado nunca tapa "Guardar".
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
