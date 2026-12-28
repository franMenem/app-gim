import { useState } from 'react'

export const INSTALL_NOTICE_KEY = 'installNoticeDismissed'

/** `navigator.standalone` solo existe en Safari de iPhone: `false` = abierto en Safari, sin instalar. */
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
 * Aviso de Inicio: en Safari de iPhone sin instalar, lo que se guarda queda en Safari y no pasa a la app
 * instalada. Se puede cerrar y el cierre se recuerda. No aparece en computadoras ni en Android.
 */
export function InstallNotice() {
  const [dismissed, setDismissed] = useState(wasDismissed)
  if (dismissed || !isSafariNotInstalled()) return null

  function close() {
    setDismissed(true)
    try {
      localStorage.setItem(INSTALL_NOTICE_KEY, '1')
    } catch {
      // sin almacenamiento el aviso vuelve la próxima vez; no es grave
    }
  }

  return (
    <section aria-label="Instalar la app" className="flex items-start gap-2 rounded-2xl bg-powerbg py-3 pl-3.5 pr-1.5">
      <p className="m-0 flex-1 text-[15px] font-semibold text-power">
        Para no perder tus datos, instalá la app: Compartir → Agregar a inicio. Lo que guardes acá en Safari no pasa a la app instalada.
      </p>
      <button type="button" aria-label="Cerrar aviso" onClick={close} className="-mt-1 flex h-11 w-11 flex-none items-center justify-center text-power">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
      </button>
    </section>
  )
}
