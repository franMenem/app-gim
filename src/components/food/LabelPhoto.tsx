/** Fills in a food's form from a photo of the label. It saves nothing: that is up to the person using it. */
import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import { AccountError } from '../../data/accounts/client'
import { useAccount } from '../../data/CloudProvider'
import { LabelError, readLabel, type LabelFailure } from '../../data/foodAi/client'
import { createPost } from '../../data/sync/http'
import type { LabelResult } from '../../domain/food/labelReading'
import { prepareLabelPhoto, toBase64 } from '../../lib/labelPhoto'
import { NO_ACCESS_TEXT } from '../cloudTexts'

const NOTICE = 'La foto se manda a Anthropic para leerla. Sacale solo a la etiqueta.'
const READING = 'Leyendo la etiqueta…'
const DONE = 'Leído de la foto. Comparalo con el paquete antes de guardar.'
const MISMATCH = 'Estos números no cierran. Revisalos con el paquete.'
const FAILURE_TEXT: Record<LabelFailure, string> = {
  unreadable: 'No pudimos leer la tabla. Probá con más luz y de frente, o cargala a mano.',
  offline: 'Sin señal. Cargala a mano.',
  month_cap: 'Llegaste al tope de este mes. Cargala a mano.',
  unavailable: 'La lectura de fotos no está disponible. Cargala a mano.',
  no_access: NO_ACCESS_TEXT,
  failed: 'No se pudo leer la foto. Probá de nuevo o cargala a mano.',
}

const secondary = 'flex min-h-14 flex-none items-center justify-center gap-2.5 rounded-xl border border-line2 bg-surface px-3 text-[17px] font-semibold disabled:opacity-40'

function useOnline() {
  const [online, setOnline] = useState(() => navigator.onLine)
  useEffect(() => {
    const update = () => setOnline(navigator.onLine)
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    return () => {
      window.removeEventListener('online', update)
      window.removeEventListener('offline', update)
    }
  }, [])
  return online
}

/** The address of a blob, released when it changes or on leaving. */
function useObjectUrl(blob: Blob | undefined) {
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    if (!blob) return setUrl(undefined)
    const created = URL.createObjectURL(blob)
    setUrl(created)
    return () => URL.revokeObjectURL(created)
  }, [blob])
  return url
}

export function LabelPhoto({ onReading, onBusy }: { onReading(result: LabelResult): void; onBusy(busy: boolean): void }) {
  const { account, noticeNoAccess } = useAccount()
  const online = useOnline()
  // the reading in progress; `blob` appears once the photo has been shrunk
  const [reading, setReading] = useState<{ blob?: Blob }>()
  // the last one read fine: if another fails, it stays with its notices
  const [last, setLast] = useState<{ blob: Blob; mismatch: boolean }>()
  const [failure, setFailure] = useState<LabelFailure>()
  const [big, setBig] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  // cancelling, taking another or leaving advance the turn: an earlier one's response is ignored
  const turn = useRef(0)
  const url = useObjectUrl(reading ? reading.blob : last?.blob)

  useEffect(() => () => void turn.current++, [])
  // once the connection is back, that notice no longer applies
  useEffect(() => {
    if (online) setFailure((shown) => (shown === 'offline' ? undefined : shown))
  }, [online])

  function finish() {
    setReading(undefined)
    onBusy(false)
  }

  function cancel() {
    turn.current++
    finish()
  }

  async function read(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = '' // otherwise, choosing the same photo again fires nothing
    if (!file) return
    const mine = ++turn.current
    setFailure(undefined)
    setBig(false)
    setReading({})
    onBusy(true)
    try {
      const blob = await prepareLabelPhoto(file)
      if (mine !== turn.current) return
      setReading({ blob })
      const image = await toBase64(blob)
      if (mine !== turn.current) return
      const result = await readLabel(createPost(account?.id), image)
      if (mine !== turn.current) return
      setLast({ blob, mismatch: result.mismatch })
      onReading(result)
    } catch (error) {
      if (mine !== turn.current) return
      const failed = error instanceof LabelError ? error.failure : 'failed'
      setFailure(failed)
      if (failed === 'no_access') noticeNoAccess(new AccountError('no_access', NO_ACCESS_TEXT))
    }
    finish()
  }

  const shown = reading ? READING : !online ? FAILURE_TEXT.offline : failure ? FAILURE_TEXT[failure] : ''

  return (
    <div className="flex flex-col gap-3">
      {!reading && (
        <>
          <button
            type="button"
            onClick={() => input.current?.click()} // in the same tap: otherwise iOS does not open the camera
            disabled={!online || failure === 'month_cap'}
            className={secondary}
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="text-accent">
              <path d="M4 8h3l2-2.5h6L17 8h3v11H4z" />
              <circle cx="12" cy="13" r="3.5" />
            </svg>
            {last ? 'Sacar otra foto' : 'Leer la etiqueta con una foto'}
          </button>
          <p className="m-0 text-sm text-muted">{NOTICE}</p>
        </>
      )}
      <input ref={input} type="file" accept="image/*" capture="environment" onChange={read} className="hidden" />
      {/* it is always there: a screen reader announces what appears inside, not a new element */}
      <p role="status" className="m-0 text-center font-semibold empty:sr-only">{shown}</p>
      {url && (
        <button
          type="button"
          onClick={() => setBig(!big)}
          aria-label={big ? 'Achicar la foto' : 'Agrandar la foto'}
          className={big ? 'w-full' : 'self-center'}
        >
          <img src={url} alt="Foto de la etiqueta" className={big ? 'w-full rounded-xl' : 'max-h-32 max-w-full rounded-xl'} />
        </button>
      )}
      {reading ? (
        <button type="button" onClick={cancel} className={secondary}>Cancelar</button>
      ) : last && (
        <>
          <p className="m-0 text-soft">{DONE}</p>
          {last.mismatch && <p className="m-0 text-sm font-semibold text-warn">{MISMATCH}</p>}
        </>
      )}
    </div>
  )
}
