/** What is being done in the "Cuenta" section: the question, the error and what is in progress. */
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
 * The question, the error and what is in progress live here and not in each form: the sync state can change what is
 * shown without losing them.
 */
export function useAccountActions() {
  const cloud = useAccount()
  const [question, setQuestion] = useState<Question>()
  const [doing, setDoing] = useState<Doing>()
  const [error, setError] = useState<string>()
  const working = useRef(false) // two quick taps arrive before the screen re-renders
  const mounted = useRef(false)
  const asking = useRef(false)
  const cancelQuestion = useRef(cloud.cancelQuestion)
  cancelQuestion.current = cloud.cancelQuestion

  // Leaving with the question open cancels it: otherwise nobody could sign in or out until reloading. In StrictMode's
  // double mount there is none yet.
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

  /** Returns how it went, or nothing if something was already in progress or the screen is gone. */
  async function run<T extends Result>(what: Doing, action: () => Promise<T>): Promise<T | undefined> {
    if (working.current) return
    working.current = true
    setDoing(what)
    setError(undefined)
    let result: Result
    try {
      result = await action()
    } catch {
      // it should not happen (`session.ts` does not throw); just in case, so that no question is left held
      void cancelQuestion.current().catch(() => undefined)
      result = { kind: 'failed', text: FAILED }
    }
    if (!mounted.current) {
      // the question arrived when there was nowhere left to show it
      if (result.kind === 'ask' || result.kind === 'recreated') void cancelQuestion.current().catch(() => undefined)
      return
    }
    // the reload was already requested: everything stays still until it arrives
    if (result.kind === 'entered' || result.kind === 'left') return result as T
    if (result.kind === 'ask' || result.kind === 'recreated') show(result)
    else if (result.kind !== 'failed' || !result.asking) show(undefined)
    if (result.kind === 'failed') setError(result.text)
    working.current = false
    setDoing(undefined)
    return result as T
  }

  /** Releases the question without waiting: the server sign-out is sent in the background. */
  function cancel(): void {
    if (working.current) return
    show(undefined)
    setError(undefined)
    void cancelQuestion.current().catch(() => undefined)
  }

  return { cloud, question, doing, error, run, cancel, clearError: () => setError(undefined) }
}

export type Actions = ReturnType<typeof useAccountActions>
