import { useLayoutEffect } from 'react'

/** Se llega tocando algo que está abajo en el detalle: sin esto, la pantalla abre corrida. */
export function useFromTop() {
  useLayoutEffect(() => { document.documentElement.scrollTop = 0 }, [])
}
