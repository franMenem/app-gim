import { useEffect, useState, type CSSProperties } from 'react'

/**
 * Área que el iPhone deja visible con el teclado abierto. Sin teclado, o si el navegador no la informa, `undefined`: se
 * usa toda la pantalla. No sigue los cambios de zoom: medir una pantalla alejada y agrandar con eso lo de adentro la
 * aleja más, y queda redibujándose sin parar (pasó en WebKit de Linux al achicar la ventana).
 * Las hojas con campos se anclan arriba de esa área, así el teclado nunca tapa "Guardar".
 */
export function useVisibleArea(): CSSProperties | undefined {
  const read = (): CSSProperties | undefined => {
    const viewport = typeof window === 'undefined' ? undefined : window.visualViewport
    if (!viewport || Math.abs((viewport.scale ?? 1) - 1) > 0.01) return undefined
    const page = document.documentElement.clientHeight // no cambia con el teclado; en jsdom es 0
    return page > 0 && viewport.height >= page - 1 ? undefined : { top: viewport.offsetTop, height: viewport.height }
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
