import { useEffect, useState, useSyncExternalStore } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { awayTooLong, localDay, resolveDay } from '../domain/food/days'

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

/** Se llama al anotar, guardar o borrar, antes de ir al día: ese se muestra aunque tocara volver a hoy. */
export function markNoted(): void {
  noted = true
}

/** Guarda desde cuándo está oculta o, al verse, decide si hay que volver a hoy. */
function record(): void {
  // sin almacenamiento la app sigue andando, sin esta regla
  try {
    if (document.visibilityState === 'hidden') {
      localStorage.setItem(HIDDEN_AT, String(Date.now()))
      return
    }
    const hiddenAt = localStorage.getItem(HIDDEN_AT)
    if (hiddenAt === null) return
    localStorage.removeItem(HIDDEN_AT)
    if (awayTooLong(Number(hiddenAt), Date.now())) localStorage.setItem(BACK_TO_TODAY, '1')
  } catch {
    // sin almacenamiento no hay qué recordar
  }
}

function backToToday(): boolean {
  try {
    return localStorage.getItem(BACK_TO_TODAY) !== null
  } catch {
    return false
  }
}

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
    try {
      localStorage.removeItem(BACK_TO_TODAY)
    } catch {
      return
    }
    if (!keep && param !== null) navigate('/comida', { replace: true })
    // una vez por cada vez que se muestra
  }, [pending, key])

  return { day: resolveDay(param, today), today }
}
