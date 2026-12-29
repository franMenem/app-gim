import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react'
import { useLocation, useNavigate, useNavigationType, useSearchParams, type Location } from 'react-router-dom'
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

// dónde está la persona ahora: guardar tarda, y mientras puede haberse ido de la pantalla que guarda
let here: Location
const FOOD = /^\/comida(\/|$)/
const NOTING = /^\/comida\/(agregar|cantidad|anotado|alimento|objetivo)(\/|$)/
// con qué reemplazar la entrada a la que se llega, mientras el historial retrocede; `noted`: es el día de lo anotado
let returning: { path: string; noted: boolean } | undefined

/** A nivel de la app: sigue dónde está la persona y, al llegar a la primera entrada, la reemplaza por el día anotado. */
export function useReturnToDay(): void {
  const navigate = useNavigate()
  const location = useLocation()
  const type = useNavigationType()
  useLayoutEffect(() => {
    here = location
  })
  useEffect(() => {
    const target = returning
    returning = undefined
    // solo vale para la llegada que pidió: retrocediendo, a la primera entrada
    // ni fuera de Comida: desarmando de más no se pisa otra sección
    if (!target || type !== 'POP' || stepsBack(location.state) > 0 || !FOOD.test(location.pathname)) return
    noted = target.noted
    navigate(target.path, { replace: true })
  }, [location.key])
}

/**
 * La única forma de volver al día después de anotar, guardar o borrar: así ese día se muestra aunque tocara volver
 * a hoy. Desarma lo que se abrió encima del día: "atrás" no vuelve a la búsqueda ni repite la anotación.
 * Se llama al terminar de guardar. Si falla después de que la persona salió no se avisa aparte: el día muestra que
 * no está, y alcanza.
 */
export function useGoToNotedDay(): (day: string) => void {
  const navigate = useNavigate()
  return (day) => {
    // ya salió, o ya está en el día: no se la mueve
    if (!NOTING.test(here.pathname)) return
    const path = dayPath(day, localDay(new Date()))
    const steps = stepsBack(here.state)
    // lo pone el router del navegador: cuántas entradas hay de verdad debajo de esta
    const below = (window.history.state as { idx?: number } | null)?.idx
    if (steps === 0 || (below !== undefined && steps > below)) {
      noted = true
      navigate(path, { replace: true })
      return
    }
    returning = { path, noted: true }
    navigate(-steps)
  }
}

/**
 * Sale a la búsqueda desde la edición de un alimento que ya no está. Con dos entradas o más debajo, son su cantidad y
 * la búsqueda. Con una, es la cantidad: se vuelve a ella para reemplazarla, así no queda atrás.
 */
export function useGoToSearch(): (path: string) => void {
  const navigate = useNavigate()
  const { state } = useLocation()
  return (path) => {
    const steps = stepsBack(state)
    if (steps >= 2) navigate(-2)
    else if (steps === 1) {
      returning = { path, noted: false }
      navigate(-1)
    } else navigate(path, { replace: true })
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
