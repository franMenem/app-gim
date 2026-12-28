/** Lo que se está haciendo en la sección Cuenta: la pregunta, el error y lo que está en curso. */
import { useEffect, useRef, useState } from 'react'
import type { Account } from '../data/accounts/device'
import type { Entered } from '../data/accounts/session'
import { useAccount } from '../data/CloudProvider'
import { FAILED } from './cloudTexts'

export type Question =
  | { kind: 'ask'; account: Account; counts: Extract<Entered, { kind: 'ask' }>['counts'] }
  | { kind: 'recreated'; account: Account }
type Doing = 'enter' | 'answer' | 'leave' | 'password'
type Result = Entered | { kind: 'left' } | { kind: 'changed' }

/**
 * La pregunta, el error y lo que está en curso viven acá y no en cada formulario: el estado de la sincronización puede
 * cambiar lo que se muestra sin perderlos.
 */
export function useAccountActions() {
  const cloud = useAccount()
  const [question, setQuestion] = useState<Question>()
  const [doing, setDoing] = useState<Doing>()
  const [error, setError] = useState<string>()
  const working = useRef(false) // dos toques seguidos llegan antes de que la pantalla se redibuje
  const mounted = useRef(false)
  const asking = useRef(false)
  const cancelQuestion = useRef(cloud.cancelQuestion)
  cancelQuestion.current = cloud.cancelQuestion

  // Irse con la pregunta abierta la cancela: si no, nadie podría entrar ni salir hasta recargar. En el doble montaje
  // de StrictMode todavía no hay ninguna.
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      if (asking.current) void cancelQuestion.current().catch(() => undefined)
    }
  }, [])

  function show(next: Question | undefined) {
    asking.current = next !== undefined
    setQuestion(next)
  }

  /** Devuelve cómo salió, o nada si ya había algo en curso o la pantalla ya no está. */
  async function run<T extends Result>(what: Doing, action: () => Promise<T>): Promise<T | undefined> {
    if (working.current) return
    working.current = true
    setDoing(what)
    setError(undefined)
    let result: Result
    try {
      result = await action()
    } catch {
      // no debería pasar (`session.ts` no lanza); por las dudas, que no quede una pregunta retenida
      void cancelQuestion.current().catch(() => undefined)
      result = { kind: 'failed', text: FAILED }
    }
    if (!mounted.current) {
      // la pregunta llegó cuando ya no había dónde mostrarla
      if (result.kind === 'ask' || result.kind === 'recreated') void cancelQuestion.current().catch(() => undefined)
      return
    }
    // ya se pidió la recarga: queda todo quieto hasta que llegue
    if (result.kind === 'entered' || result.kind === 'left') return result as T
    if (result.kind === 'ask' || result.kind === 'recreated') show(result)
    else if (result.kind !== 'failed' || !result.asking) show(undefined)
    if (result.kind === 'failed') setError(result.text)
    working.current = false
    setDoing(undefined)
    return result as T
  }

  /** Suelta la pregunta sin esperar: la salida del servidor se manda por detrás. */
  function cancel(): void {
    if (working.current) return
    show(undefined)
    setError(undefined)
    void cancelQuestion.current().catch(() => undefined)
  }

  return { cloud, question, doing, error, run, cancel, clearError: () => setError(undefined) }
}

export type Actions = ReturnType<typeof useAccountActions>
