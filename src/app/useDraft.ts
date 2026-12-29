import { useEffect, useRef, useState } from 'react'

/**
 * Un campo que se guarda solo: al salir del campo, de la pantalla o al pasar la app a segundo plano, y únicamente si
 * se cambió el texto. Sin tocar, sigue a lo guardado.
 */
export function useDraft(stored: string, save: (text: string) => Promise<unknown>) {
  const [draft, setDraft] = useState<string>()
  // lo escrito y lo que había al empezar; en refs para que lo vean los avisos de salida
  const pending = useRef<{ text: string; base: string }>()
  const latest = useRef(save)
  latest.current = save

  /** Devuelve si no quedó nada sin guardar. */
  function commit(): Promise<boolean> {
    const typed = pending.current
    if (!typed || typed.text === typed.base) return Promise.resolve(true)
    pending.current = { text: typed.text, base: typed.text }
    return latest.current(typed.text).then(
      () => {
        if (pending.current?.text === typed.text) {
          pending.current = undefined
          setDraft(undefined)
        }
        return true
      },
      // no salió: queda escrito y se vuelve a intentar en la próxima salida
      () => {
        pending.current = typed
        return false
      },
    )
  }

  useEffect(() => {
    const onHide = () => void (document.visibilityState === 'hidden' && commit())
    document.addEventListener('visibilitychange', onHide)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      void commit()
    }
  }, [])

  return {
    value: draft ?? stored,
    change(text: string) {
      pending.current = { text, base: pending.current?.base ?? stored }
      setDraft(text)
    },
    commit,
  }
}
