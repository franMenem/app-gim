import { useEffect, useState, useSyncExternalStore } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { awayTooLong, localDay, resolveDay } from '../domain/food/days'
import { dayPath, stepsBack } from './foodPaths'

/*
 * Qué día muestra Comida. Quedar mirando otro día no tiene que hacer anotar ahí la comida siguiente: si la app
 * estuvo oculta un rato largo, la próxima vez que se muestre `/comida` va a hoy.
 */
const HIDDEN_AT = 'comidaOcultaDesde'
const BACK_TO_TODAY = 'comidaVolverAHoy'

const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

// en memoria: se anota y se muestra el día en el mismo momento
let noted = false
// también en memoria, para que la regla ande sin almacenamiento y aunque otra pestaña borre la marca
let hiddenSince: number | undefined
let goBackToToday = false

// sin almacenamiento la app sigue andando: queda lo que está en memoria
function stored(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function store(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    // sin almacenamiento no hay qué recordar
  }
}

/** Guarda desde cuándo está oculta o, al verse, decide si hay que volver a hoy. */
function record(): void {
  const saved = stored(HIDDEN_AT)
  // vale la hora más vieja: ni un segundo "hidden" ni otra pestaña la corren
  const since = Math.min(hiddenSince ?? Infinity, saved === null ? Infinity : Number(saved))
  if (document.visibilityState === 'hidden') {
    hiddenSince = since === Infinity ? Date.now() : since
    store(HIDDEN_AT, String(hiddenSince))
    return
  }
  if (since === Infinity) return
  hiddenSince = undefined
  store(HIDDEN_AT, null)
  if (awayTooLong(since, Date.now())) {
    goBackToToday = true
    store(BACK_TO_TODAY, '1')
  }
}

const backToToday = (): boolean => goBackToToday || stored(BACK_TO_TODAY) !== null

/** A nivel de la app: vale aunque se haya ocultado en otra pantalla. */
export function useWatchAway(): void {
  // en el primer dibujado, antes de que alguna pantalla mire: así vale también después de una recarga
  useState(() => {
    if (document.visibilityState === 'visible') record()
  })
  useEffect(() => {
    const onChange = () => {
      record()
      listeners.forEach((listener) => listener())
    }
    document.addEventListener('visibilitychange', onChange)
    return () => document.removeEventListener('visibilitychange', onChange)
  }, [])
}

/** El día de hoy, al día también después de la medianoche y al volver a la app. */
export function useToday(): string {
  const [today, setToday] = useState(() => localDay(new Date()))
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const refresh = () => {
      const now = new Date()
      setToday(localDay(now))
      clearTimeout(timer)
      timer = setTimeout(refresh, new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime() - now.getTime())
    }
    refresh()
    document.addEventListener('visibilitychange', refresh)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [])
  return today
}

// el día al que se está volviendo, mientras el historial retrocede
let returningTo: string | undefined

/** A nivel de la app: al llegar a la primera entrada, la reemplaza por el día anotado. */
export function useReturnToDay(): void {
  const navigate = useNavigate()
  const { key } = useLocation()
  useEffect(() => {
    if (returningTo === undefined) return
    const path = returningTo
    returningTo = undefined
    navigate(path, { replace: true })
  }, [key])
}

/**
 * La única forma de volver al día después de anotar, guardar o borrar: así ese día se muestra aunque tocara volver
 * a hoy. Desarma lo que se abrió encima del día: "atrás" no vuelve a la búsqueda ni repite la anotación.
 */
export function useGoToNotedDay(): (day: string) => void {
  const navigate = useNavigate()
  const steps = stepsBack(useLocation().state)
  return (day) => {
    noted = true
    const path = dayPath(day, localDay(new Date()))
    if (steps === 0) return navigate(path, { replace: true })
    returningTo = path
    navigate(-steps)
  }
}

/** El día que muestra `/comida`. */
export function useShownDay(): { day: string; today: string } {
  const today = useToday()
  const [params] = useSearchParams()
  const { key } = useLocation()
  const navigate = useNavigate()
  const pending = useSyncExternalStore(subscribe, backToToday)
  const param = params.get('dia')

  // no en `useLayoutEffect`: al abrir, el router todavía no escucha y la redirección se pierde
  useEffect(() => {
    // lo recién anotado gana, una sola vez
    const keep = noted
    noted = false
    if (!backToToday()) return
    goBackToToday = false
    store(BACK_TO_TODAY, null)
    if (!keep && param !== null) navigate('/comida', { replace: true })
    // una vez por cada vez que se muestra
  }, [pending, key])

  return { day: resolveDay(param, today), today }
}
