/** Escanear un producto: con el video, con una foto o escribiendo el número. */
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { FoodPage } from '../../components/food/FoodPage'
import { Scanner, type CameraFailure } from '../../components/food/Scanner'
import { ScreenHeader } from '../../components/ScreenHeader'
import { primaryButton } from '../../components/Sheet'
import { useToday } from '../../data/hooks'
import { lookupCode, type Lookup } from '../../data/off/lookup'
import { useRepos } from '../../data/ReposProvider'
import { readBarcode } from '../../domain/food/barcode'
import { fallbackName } from '../../domain/food/offProduct'
import type { FoodOption } from '../../domain/food/search'
import { loadReader, readCode } from '../../lib/barcodeReader'
import { addPath, amountPath, customFoodPath, readDayMeal, stepsBack } from '../foodPaths'

/** Lo que viaja a la cantidad: el producto consultado, que todavía no está guardado en ningún lado. */
export type Carried = { pasos: number; producto?: { option: FoodOption; doubtful: boolean } }
/** Lo que viaja a la etiqueta. `nombre` solo si Open Food Facts lo tenía. */
export type FromCode = { pasos: number; codigo?: string; nombre?: string }

/** `label`: se ofrece cargarlo desde la etiqueta, con esto. */
type Message = { text: string; label?: Omit<FromCode, 'pasos'> }

const HELP_MS = 20_000
const SEARCHING = 'Buscando el producto…'
const INVALID = 'Ese número no es un código de barras válido. Revisalo.'
const STORE = 'Es un código del comercio, no del producto.'
const NO_READER = 'No se pudo cargar el lector. Escribí el número.'
const NO_CODE = 'No encontramos un código en la foto. Probá más cerca y sin reflejos.'
const HELP = '¿No lo lee? Alejá un poco el teléfono, sacá una foto o escribí el número.'
const CAMERA_TEXT: Record<CameraFailure, string> = {
  denied: 'No hay permiso para usar la cámara. Podés sacar una foto o escribir el número.',
  unavailable: 'No se pudo abrir la cámara.',
}
const FAILED_TEXT = {
  offline: 'Sin señal. Podés cargarlo desde la etiqueta.',
  missing: 'Ese producto no está en Open Food Facts.',
  unavailable: 'Open Food Facts no está respondiendo. Esperá un minuto y probá de nuevo.',
}

const secondary = 'flex min-h-14 flex-none items-center justify-center gap-2.5 rounded-xl border border-line2 bg-surface px-3 text-[17px] font-semibold disabled:opacity-40'

export default function FoodBarcode() {
  const today = useToday()
  const [params] = useSearchParams()
  const { state } = useLocation()
  const navigate = useNavigate()
  const { food } = useRepos()
  const [reader, setReader] = useState<'loading' | 'ready' | 'failed'>('loading')
  const [scanning, setScanning] = useState(true)
  const [cameraFailure, setCameraFailure] = useState<CameraFailure>()
  const [message, setMessage] = useState<Message>()
  const [searching, setSearching] = useState(false)
  const [slow, setSlow] = useState(false)
  const [number, setNumber] = useState('')
  const photo = useRef<HTMLInputElement>(null)
  // la consulta o la lectura de foto en curso: cada acción nueva la descarta
  const current = useRef<AbortController>()

  function begin(): AbortSignal {
    current.current?.abort()
    current.current = new AbortController()
    setSearching(false)
    return current.current.signal
  }

  function load() {
    setReader('loading')
    loadReader().then(
      () => setReader('ready'),
      () => {
        setReader('failed')
        setMessage((shown) => shown ?? { text: NO_READER })
      })
  }

  useEffect(() => {
    load()
    return () => current.current?.abort()
  }, [])

  const cameraOn = scanning && !cameraFailure && reader === 'ready'
  useEffect(() => {
    setSlow(false)
    if (!cameraOn) return
    const timer = window.setTimeout(() => setSlow(true), HELP_MS)
    return () => window.clearTimeout(timer)
  }, [cameraOn])

  function again() {
    begin()
    setMessage(undefined)
    setCameraFailure(undefined)
    setScanning(true)
    if (reader === 'failed') load()
  }

  // Cancelar en la cámara del sistema (Safari 16.4 o más; sin el evento queda "Escanear de nuevo").
  // React no escucha `cancel` en un `input`: va por `ref`.
  const onCancel = useRef(again)
  useEffect(() => { onCancel.current = again })
  useEffect(() => {
    const input = photo.current
    const listener = () => onCancel.current()
    input?.addEventListener('cancel', listener)
    return () => input?.removeEventListener('cancel', listener)
  }, [])

  const read = readDayMeal(params, today)
  if (!read) return <Navigate to="/comida" replace />
  const { day, meal } = read
  const steps = stepsBack(state)

  async function search(input: string, signal: AbortSignal) {
    const barcode = readBarcode(input)
    // un número mal escrito no corta la cámara
    if (barcode.kind === 'invalid') return setMessage({ text: INVALID })
    setScanning(false)
    // sin consultar ni guardar con ese código: cambia en cada paquete
    if (barcode.kind === 'store') return setMessage({ text: STORE, label: {} })
    const { code } = barcode
    setMessage(undefined)
    setSearching(true)
    const result = await lookupCode(code, food, signal).catch((): Lookup => ({ kind: 'unavailable' }))
    if (signal.aborted) return
    setSearching(false)
    switch (result.kind) {
      case 'own':
      case 'eaten':
      case 'found': {
        const carried: Carried = { pasos: steps,
          ...(result.kind === 'found' && { producto: { option: result.option, doubtful: result.doubtful } }) }
        return navigate(amountPath(day, meal, result.foodId), { replace: true, state: carried })
      }
      case 'noKcal':
        return setMessage({ text: `«${result.name ?? fallbackName(code)}» está, pero sin calorías.`,
          label: { codigo: code, ...(result.name !== undefined && { nombre: result.name }) } })
      default:
        return setMessage({ text: FAILED_TEXT[result.kind], label: { codigo: code } })
    }
  }

  /** Lo leído por la cámara o por la foto también se ve en el campo. */
  function found(text: string, signal: AbortSignal) {
    const barcode = readBarcode(text)
    setNumber(barcode.kind === 'product' ? barcode.code : text)
    void search(text, signal)
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    void search(number, begin())
  }

  function takePhoto() {
    begin()
    setMessage(undefined)
    setScanning(false)
    photo.current?.click() // en el mismo toque: si no, iOS no abre la cámara
  }

  async function readPhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = '' // si no, elegir la misma foto otra vez no dispara nada
    if (!file) return
    const signal = begin()
    setMessage(undefined)
    setScanning(false)
    setSearching(true)
    // por separado: si no cargó el lector, la foto no tiene la culpa
    try {
      await loadReader()
    } catch {
      if (signal.aborted) return
      setSearching(false)
      setReader('failed')
      return setMessage({ text: NO_READER })
    }
    const text = await readCode(file).catch(() => undefined)
    if (signal.aborted) return
    setSearching(false)
    if (text === undefined) return setMessage({ text: NO_CODE })
    found(text, signal)
  }

  const label = message?.label
  const shown = searching ? SEARCHING : message?.text ?? (cameraOn && slow ? HELP : '')
  // con la cámara cortada y sin nada en curso siempre hay cómo volver
  const stopped = !searching && (!scanning || cameraFailure !== undefined || reader === 'failed')

  return (
    <FoodPage>
      <ScreenHeader title="Escanear" back={addPath(day, meal)} backLabel="Volver a la búsqueda" pop={steps > 0} />

      {cameraOn && (
        <>
          <Scanner
            onRead={(text) => found(text, begin())}
            onFailure={(failure) => {
              setCameraFailure(failure)
              setMessage({ text: CAMERA_TEXT[failure] })
            }}
          />
          <p className="m-0 text-center text-soft">Poné el código dentro del recuadro.</p>
        </>
      )}
      {/* el mismo lugar mientras carga el lector: la pantalla no salta */}
      {scanning && !cameraFailure && reader === 'loading' && <div className="aspect-[4/3] w-full flex-none rounded-2xl bg-black" />}

      <div className={label ? 'flex flex-col gap-3 rounded-2xl border border-line bg-surface p-4' : 'contents'}>
        {/* está siempre: un lector anuncia lo que aparece adentro, no el elemento nuevo */}
        <p role="status" className="m-0 break-words text-center font-semibold empty:sr-only">{shown}</p>
        {label && (
          <Link to={customFoodPath(day, meal)} replace state={{ pasos: steps, ...label } satisfies FromCode} className={primaryButton}>
            Cargarlo desde la etiqueta
          </Link>
        )}
        {stopped && <button type="button" onClick={again} className={secondary}>Escanear de nuevo</button>}
      </div>

      <button type="button" onClick={takePhoto} disabled={reader === 'failed'} className={secondary}>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="text-accent">
          <path d="M4 8h3l2-2.5h6L17 8h3v11H4z" />
          <circle cx="12" cy="13" r="3.5" />
        </svg>
        Sacar una foto
      </button>
      <input ref={photo} type="file" accept="image/*" capture="environment" onChange={readPhoto} className="hidden" />

      <form onSubmit={submit} noValidate className="flex flex-col gap-1.5">
        <label htmlFor="barcode-number" className="text-sm font-semibold text-soft">O escribí el número</label>
        <div className="flex gap-2">
          <input
            id="barcode-number"
            inputMode="numeric"
            autoComplete="off"
            enterKeyHint="search"
            placeholder="779..."
            value={number}
            onChange={(e) => {
              // lo que se buscaba o se ofrecía era del número anterior
              begin()
              setNumber(e.target.value)
              setMessage(undefined)
            }}
            className="box-border h-[52px] w-full min-w-0 flex-1 rounded-xl border border-line bg-surface px-3.5 text-[17px] text-fg focus:border-accent"
          />
          <button type="submit" className={`${secondary} h-[52px] min-h-[52px] px-4`}>Buscar</button>
        </div>
      </form>

      <p className="m-0 mt-auto text-sm text-muted">
        Open Food Facts recibe el número y, como cualquier sitio, tu dirección de internet. La cámara no graba nada.
      </p>
    </FoodPage>
  )
}
