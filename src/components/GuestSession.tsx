/**
 * El entrenamiento que quedó abierto sin cuenta. La pantalla del día ya no se ve sin entrar, así que desde Entrar se
 * lo termina o se lo descarta.
 */
import { useEffect, useRef, useState } from 'react'
import type { GuestSpace } from '../data/hooks'
import { useRepos } from '../data/ReposProvider'
import { plural } from '../lib/format'
import { DOUBLE_TAP_MS } from '../lib/touch'
import { box, outline, primary, warnBox } from './accountStyles'
import { FAILED } from './cloudTexts'

/** `id`: el del texto que explica por qué no se puede entrar. */
export function GuestSession({ session, id }: { session: NonNullable<GuestSpace['open']>; id: string }) {
  const { sessions, meta } = useRepos()
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const working = useRef(false) // dos toques seguidos llegan antes de que la pantalla se redibuje
  // al cancelar la confirmación el botón tocado desaparece: el foco vuelve a "Descartarlo"
  const discardButton = useRef<HTMLButtonElement>(null)
  const returnFocus = useRef(false)
  useEffect(() => {
    if (!returnFocus.current || confirming) return
    returnFocus.current = false
    discardButton.current?.focus()
  }, [confirming])
  const series = plural(session.sets, 'serie', 'series')

  async function close(action: () => Promise<void>) {
    if (working.current) return
    working.current = true
    setBusy(true)
    setFailed(false)
    try {
      await action()
      await Promise.all([meta.set('restEndAt', undefined), meta.set('restFor', undefined)])
    } catch {
      setFailed(true)
    } finally {
      working.current = false
      setBusy(false)
    }
  }

  return (
    <section aria-label="Entrenamiento sin terminar" className="flex flex-col gap-2 rounded-2xl bg-powerbg p-3.5">
      <div id={id} className="flex flex-col gap-1 text-power">
        <p className="m-0 text-[15px] font-bold">Quedó un entrenamiento sin terminar</p>
        <p className="m-0 break-words text-sm font-semibold">{session.dayName ? `${session.dayName} · ${series}` : series}</p>
        <p className="m-0 text-sm text-powersoft">Terminá o descartá el entrenamiento antes de entrar.</p>
      </div>
      {session.sets === 0 ? (
        // sin `withSets`: si mientras tanto se anotó una serie, no se borra
        <button type="button" disabled={busy} onClick={() => void close(() => sessions.discard(session.id))} className={outline}>
          Descartarlo
        </button>
      ) : confirming ? (
        <ConfirmDiscard
          text={`Se ${session.sets === 1 ? 'borra' : 'borran'} ${series}. No se puede deshacer.`}
          busy={busy}
          onCancel={() => {
            returnFocus.current = true
            setConfirming(false)
          }}
          onConfirm={() => void close(() => sessions.discard(session.id, { withSets: true }))}
        />
      ) : (
        <>
          <button type="button" disabled={busy} onClick={() => void close(() => sessions.finish(session.id, {}))} className={primary}>
            Terminarlo y guardarlo
          </button>
          <button ref={discardButton} type="button" disabled={busy} onClick={() => setConfirming(true)} className={outline}>Descartarlo</button>
        </>
      )}
      {failed && <p role="alert" className={warnBox}>{FAILED}</p>}
    </section>
  )
}

function ConfirmDiscard({ text, busy, onCancel, onConfirm }: {
  text: string; busy: boolean; onCancel(): void; onConfirm(): void
}) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => ref.current?.focus(), [])
  // aparece donde estaba "Descartarlo": el segundo toque de un toque doble no puede confirmar
  const shownAt = useRef(Date.now())
  const confirm = () => {
    if (Date.now() - shownAt.current >= DOUBLE_TAP_MS) onConfirm()
  }

  return (
    <div ref={ref} tabIndex={-1} role="group" aria-labelledby="descartar-sin-cuenta" className={box}>
      <p id="descartar-sin-cuenta" className="m-0 text-sm font-semibold">{text}</p>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" disabled={busy} onClick={onCancel} className={outline}>Cancelar</button>
        <button type="button" disabled={busy} onClick={confirm} className={primary}>Sí, descartarlo</button>
      </div>
    </div>
  )
}
