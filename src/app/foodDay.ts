import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react'
import { useLocation, useNavigate, useNavigationType, useSearchParams, type Location } from 'react-router-dom'
import { useToday } from '../data/hooks'
import { awayTooLong, localDay, resolveDay } from '../domain/food/days'
import { clearDietView } from './dietView'
import { dayPath, stepsBack } from './foodPaths'

/*
 * Which day "Comida" shows. Being left looking at another day must not make the next meal get logged there: if the
 * app was hidden for a long while, the next time `/comida` is shown it goes to today.
 */
const HIDDEN_AT = 'comidaOcultaDesde'
const BACK_TO_TODAY = 'comidaVolverAHoy'

const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

// in memory: logging and showing the day happen at the same moment
let noted = false
// also in memory, so that the rule works without storage and even if another tab deletes the mark
let hiddenSince: number | undefined
let goBackToToday = false

// without storage the app keeps working: what is in memory remains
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
    // without storage there is nothing to remember
  }
}

/** Saves since when it has been hidden or, on becoming visible, decides whether to go back to today. */
function record(): void {
  const saved = stored(HIDDEN_AT)
  // the oldest time wins: neither a second "hidden" nor another tab moves it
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
    clearDietView()
  }
}

const backToToday = (): boolean => goBackToToday || stored(BACK_TO_TODAY) !== null

/** At app level: it holds even if the app was hidden on another screen. */
export function useWatchAway(): void {
  // on the first render, before any screen looks: that way it also holds after a reload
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

// where the person is now: saving takes a while, and meanwhile they may have left the screen that saves
let here: Location
const FOOD = /^\/comida(\/|$)/
const NOTING = /^\/comida\/(agregar|cantidad|anotado|alimento|renglon|marca)(\/|$)/
// what to replace the entry being arrived at with, while the history goes back; `noted`: it is the day of what was
// logged
let returning: { path: string; noted: boolean } | undefined

/** At app level: tracks where the person is and, on reaching the first entry, replaces it with the logged day. */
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
    // it only applies to the arrival that asked for it: going back, to the first entry
    // and not outside "Comida": if too much gets unwound, another section is not overwritten
    if (!target || type !== 'POP' || stepsBack(location.state) > 0 || !FOOD.test(location.pathname)) return
    noted = target.noted
    navigate(target.path, { replace: true })
  }, [location.key])
}

/**
 * The only way back to the day after logging, saving or deleting: that way that day is shown even if it was due to go
 * back to today. It unwinds what was opened on top of the day: "back" does not return to the search or repeat the
 * entry. It is called when saving finishes. If it fails after the person has left there is no separate notice: the day
 * shows that it is not there, and that is enough.
 */
export function useGoToNotedDay(): (day: string) => void {
  const navigate = useNavigate()
  return (day) => {
    // they already left, or are already on the day: they are not moved
    if (!NOTING.test(here.pathname)) return
    const path = dayPath(day, localDay(new Date()))
    const steps = stepsBack(here.state)
    // set by the browser router: how many entries there really are underneath this one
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
 * Leaves the edit screen of a food that no longer exists and goes to the search. With two or more entries underneath,
 * they are its amount screen and the search. With one, it is the amount screen: we go back to it to replace it, so it
 * is not left behind.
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

/** The day that `/comida` shows. */
export function useShownDay(): { day: string; today: string } {
  const today = useToday()
  const [params] = useSearchParams()
  const { key } = useLocation()
  const navigate = useNavigate()
  const pending = useSyncExternalStore(subscribe, backToToday)
  const param = params.get('dia')

  // not in `useLayoutEffect`: on opening, the router is not listening yet and the redirect is lost
  useEffect(() => {
    // what was just logged wins, only once
    const keep = noted
    noted = false
    if (!backToToday()) return
    goBackToToday = false
    store(BACK_TO_TODAY, null)
    if (!keep && param !== null) navigate('/comida', { replace: true })
    // once for each time it is shown
  }, [pending, key])

  return { day: resolveDay(param, today), today }
}
