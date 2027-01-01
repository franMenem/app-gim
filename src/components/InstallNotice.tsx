import { useState, type ReactNode } from 'react'

export const INSTALL_NOTICE_KEY = 'installNoticeDismissed'

/** `navigator.standalone` only exists in Safari on iPhone: `false` = opened in Safari, not installed. */
export function isSafariNotInstalled(): boolean {
  return (navigator as Navigator & { standalone?: boolean }).standalone === false
}

function wasDismissed(): boolean {
  try {
    return localStorage.getItem(INSTALL_NOTICE_KEY) === '1'
  } catch {
    return false
  }
}

/**
 * Invites installing the app from Safari on iPhone; each screen provides the text. It can be closed and closing it is
 * remembered. It does not appear on computers or on Android.
 */
export function InstallNotice({ children }: { children: ReactNode }) {
  const [dismissed, setDismissed] = useState(wasDismissed)
  if (dismissed || !isSafariNotInstalled()) return null

  function close() {
    setDismissed(true)
    try {
      localStorage.setItem(INSTALL_NOTICE_KEY, '1')
    } catch {
      // without storage the notice comes back next time; not serious
    }
  }

  return (
    <section aria-label="Instalar la app" className="flex items-start gap-2 rounded-2xl bg-powerbg py-3 pl-3.5 pr-1.5">
      <p className="m-0 flex-1 text-[15px] font-semibold text-power">{children}</p>
      <button type="button" aria-label="Cerrar aviso" onClick={close} className="-mt-1 flex h-11 w-11 flex-none items-center justify-center text-power">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
      </button>
    </section>
  )
}
