import { useRef, useState } from 'react'
import type { LabDraft } from '../../data/repositories'
import { formatDay } from '../../domain/labs/format'
import { plural } from '../../lib/format'
import { DOUBLE_TAP_MS } from '../../lib/touch'
import { box, outline, primary } from '../accountStyles'
import { rowHasContent } from './draft'

/** The unfinished entry: resume it or discard it (with confirmation, because it cannot be recovered). */
export function DraftCard({ draft, onResume, onDiscard }: { draft: LabDraft; onResume(): void; onDiscard(): void }) {
  const [confirming, setConfirming] = useState(false)
  const askedAt = useRef(0)
  const detail = [
    draft.reportId ? 'Cambios a un análisis' : 'Análisis nuevo',
    ...(draft.day ? [formatDay(draft.day)] : []),
    plural(draft.results.filter(rowHasContent).length, 'resultado', 'resultados'),
  ].join(' · ')

  return (
    <div role="group" aria-label="Carga sin terminar" className={box}>
      <p className="m-0 font-semibold">{confirming ? '¿Descartar la carga sin terminar?' : 'Tenés una carga sin terminar'}</p>
      <p className="m-0 text-sm text-soft [overflow-wrap:anywhere]">{confirming ? 'Lo escrito se pierde. No se puede deshacer.' : detail}</p>
      <div className="grid grid-cols-2 gap-2">
        {confirming ? (
          <>
            <button type="button" autoFocus onClick={() => setConfirming(false)} className={outline}>Cancelar</button>
            <button type="button" onClick={() => { if (Date.now() - askedAt.current >= DOUBLE_TAP_MS) onDiscard() }} className={primary}>Sí, descartar</button>
          </>
        ) : (
          <>
            <button type="button" onClick={() => { askedAt.current = Date.now(); setConfirming(true) }} className={outline}>Descartar</button>
            <button type="button" onClick={onResume} className={primary}>Seguir</button>
          </>
        )}
      </div>
    </div>
  )
}
