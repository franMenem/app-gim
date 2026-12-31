import { useLayoutEffect } from 'react'

/** One arrives by tapping something low down in the detail: without this, the screen opens scrolled. */
export function useFromTop() {
  useLayoutEffect(() => { document.documentElement.scrollTop = 0 }, [])
}
