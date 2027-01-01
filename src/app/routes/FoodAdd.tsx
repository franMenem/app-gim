import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { ScreenHeader } from '../../components/ScreenHeader'
import { useCustomFoods, useEntriesOf, useRecentEntries } from '../../data/foodHooks'
import { FOODS } from '../../data/foods'
import { useToday } from '../../data/hooks'
import { startAmount, unitsText } from '../../domain/food/amount'
import { offCode } from '../../domain/food/barcode'
import { formatAmount, formatInt } from '../../domain/food/numbers'
import { foodOptions, offOptions, searchFoods, type SearchResult } from '../../domain/food/search'
import { keyboardOpen, useVisibleArea } from '../../lib/useVisibleArea'
import { barcodePath, DIET_PATH, nextStep, readTarget, stepsBack, targetAmountPath, targetCustomPath } from '../foodPaths'
import { targetBack, targetTitle } from '../useTarget'

/** Under the name: what was eaten the last time or, if never, what it is. */
function hint(food: SearchResult): string | undefined {
  if (food.last) {
    // the amount it will open with
    const amount = startAmount(food, food.last)
    return `Última vez: ${amount.mode === 'units' ? unitsText(food.last.units!, food.unitName!) : `${amount.text} ${food.measure}`}`
  }
  if (!food.origin) return 'Cargado por vos'
  if (food.unitName && food.unitGrams) return `1 ${food.unitName.split('/')[0]} = ${formatAmount(food.unitGrams)} ${food.measure}`
  return undefined
}

export function FoodAdd() {
  const today = useToday()
  const [params] = useSearchParams()
  const { pathname, search, state } = useLocation()
  const navigate = useNavigate()
  // what was typed and the list's scroll position stay in the history entry:
  // on coming back from the amount they are still there
  const [kept] = useState(() => state as { buscado?: string; lista?: number } | null)
  const [query, setQuery] = useState(kept?.buscado ?? '')
  const list = useRef<HTMLUListElement>(null)
  const area = useVisibleArea()
  const customs = useCustomFoods()
  // fixed on opening: at midnight the list does not flicker
  const [openedOn] = useState(today)
  const entries = useRecentEntries(openedOn)
  // scanned ones are only offered when logging: not in the diet
  const isLogging = !pathname.startsWith(`${DIET_PATH}/`)
  const offIds = isLogging ? [...new Set(entries?.map((e) => e.foodId).filter((id) => offCode(id) !== undefined))].sort() : []
  const eaten = useEntriesOf(offIds)
  const options = useMemo(
    () => customs && eaten && [...foodOptions(FOODS, customs), ...offOptions(eaten, customs)], [customs, eaten])
  const results = useMemo(() => options && entries && searchFoods(query, options, entries, openedOn), [query, options, entries, openedOn])
  const loaded = results !== undefined
  useLayoutEffect(() => {
    if (loaded && list.current) list.current.scrollTop = kept?.lista ?? 0
  }, [loaded, kept])

  const target = readTarget(pathname, params, today)
  if (!target) return <Navigate to="/comida" replace />
  const back = targetBack(target, today)
  const written = /[\p{L}\p{N}]/u.test(query)
  const keepQuery = () => navigate(pathname + search, { replace: true, state: { pasos: stepsBack(state), buscado: query, lista: list.current?.scrollTop } })
  const changeQuery = (text: string) => {
    setQuery(text)
    if (list.current) list.current.scrollTop = 0
  }

  return (
    // It takes up exactly what the keyboard leaves free: the title and the search box stay put and the list scrolls.
    // The outer scroll is for when not even that fits (phone on its side, very low screen).
    <main className="fixed inset-x-0 top-0 h-dvh overflow-y-auto" style={area}>
      <div className="mx-auto flex h-full max-w-[480px] flex-col gap-4 px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-6">
        <ScreenHeader
          title={targetTitle(target, today)}
          back={back.to}
          backLabel={back.label}
          pop={stepsBack(state) > 0}
        />
        <div className="flex flex-none gap-2">
          <input
            type="search"
            aria-label="Buscar alimento"
            placeholder="Buscar alimento"
            autoFocus
            autoComplete="off"
            enterKeyHint="search"
            value={query}
            onChange={(e) => changeQuery(e.target.value)}
            className="box-border h-[52px] w-full min-w-0 flex-1 rounded-xl border border-line bg-surface px-3.5 text-[17px] text-fg focus:border-accent"
          />
          {target.kind === 'entry' && (
            <Link
              to={barcodePath(target.day, target.meal)}
              state={nextStep(state)}
              onClick={keepQuery}
              aria-label="Escanear código de barras"
              className="flex h-[52px] w-[52px] flex-none items-center justify-center rounded-xl border border-line bg-surface text-accent"
            >
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" aria-hidden="true">
                <path strokeWidth="2" d="M3 5v14M9 5v14M17 5v14" />
                <path strokeWidth="1" d="M6 5v14M13.5 5v14M21 5v14" />
              </svg>
            </Link>
          )}
        </div>

        {/* always there: a screen reader announces what appears inside, not the new element */}
        <p role="status" className="m-0 text-muted empty:sr-only">{results?.length === 0 && written ? 'No encontramos ese alimento.' : ''}</p>
        {!results ? (
          <p aria-busy="true" className="m-0 text-muted">Cargando…</p>
        ) : results.length === 0 ? (
          !written && <p className="m-0 text-muted">{target.kind === 'entry' ? 'Escribí qué comiste.' : 'Escribí qué alimento buscás.'}</p>
        ) : (
          <div className={`flex flex-col overflow-hidden rounded-2xl border border-line bg-surface ${results.length > 2 ? 'min-h-[120px]' : 'flex-none'}`}>
            <p className="m-0 flex-none border-b border-line px-3.5 py-2.5 text-sm text-muted">Calorías cada 100 g</p>
            <ul ref={list} data-scroll className="m-0 min-h-0 list-none overflow-y-auto overscroll-contain p-0">
              {results.map((food) => (
                <li key={food.id} className="border-t border-line first:border-t-0">
                  <Link
                    to={targetAmountPath(target, food.id)}
                    state={nextStep(state)}
                    onClick={keepQuery}
                    className="flex min-h-[60px] items-center gap-3 px-3.5 py-2 text-fg"
                  >
                    <span className="flex min-w-0 flex-1 flex-col break-words">
                      <span className="font-semibold">{food.name}</span>
                      <span className="text-sm text-muted">{hint(food)}</span>
                    </span>
                    <span className="flex-none text-sm tabular-nums text-soft">{formatInt(food.kcal)} kcal</span>
                  </Link>
                </li>
              ))}
              {results.some((food) => offCode(food.id) !== undefined) && (
                <li className="border-t border-line px-3.5 text-center text-sm text-muted">
                  Algunos datos son de{' '}
                  <a href="https://world.openfoodfacts.org" target="_blank" rel="noreferrer" className="inline-block py-3 text-accent underline">
                    Open Food Facts
                  </a>
                </li>
              )}
            </ul>
          </div>
        )}

        {/* with the keyboard open there is almost no room left: if there are results, it is left to the list */}
        {!(results?.length && keyboardOpen()) && <Link
          to={targetCustomPath(target)}
          // without results, the new food starts with what was typed as its name
          state={{ ...nextStep(state), ...(written && results?.length === 0 && { nombre: query.trim() }) }}
          onClick={keepQuery}
          className="flex min-h-14 flex-none items-center gap-3 rounded-xl border border-dashed border-line2 px-3.5 py-2 font-semibold text-fg"
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" className="flex-none text-accent">
            <path d="M12 5v14M5 12h14" />
          </svg>
          No está: cargarlo desde la etiqueta
        </Link>}
      </div>
    </main>
  )
}
