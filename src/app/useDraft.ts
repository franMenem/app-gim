import { useEffect, useRef, useState } from 'react'

/**
 * A field that saves itself: on leaving the field, the screen or when the app goes to the background, and only if the
 * text was changed. Untouched, it follows what is saved.
 */
export function useDraft(stored: string, save: (text: string) => Promise<unknown>) {
  const [draft, setDraft] = useState<string>()
  // what was typed and what there was at the start; in refs so that the exit handlers see it
  const pending = useRef<{ text: string; base: string }>()
  const latest = useRef(save)
  latest.current = save
  const saving = useRef<Promise<boolean>>()

  /** Returns whether nothing was left unsaved. */
  function commit(): Promise<boolean> {
    const typed = pending.current
    if (!typed) return Promise.resolve(true)
    // nothing new: if that text is still being saved, it will be known when it finishes
    if (typed.text === typed.base) return saving.current ?? Promise.resolve(true)
    pending.current = { text: typed.text, base: typed.text }
    const attempt: Promise<boolean> = latest.current(typed.text).then(
      () => {
        if (saving.current === attempt) saving.current = undefined
        if (pending.current?.text === typed.text) {
          pending.current = undefined
          setDraft(undefined)
        }
        return pending.current === undefined
      },
      // it did not go through: what was typed stays, including what was typed during the attempt, and it is retried
      // on the next exit
      () => {
        if (saving.current === attempt) saving.current = undefined
        pending.current = { text: pending.current?.text ?? typed.text, base: typed.base }
        return false
      },
    )
    saving.current = attempt
    return attempt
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
