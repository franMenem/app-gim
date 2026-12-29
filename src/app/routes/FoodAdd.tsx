import { useMemo, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { FoodPage } from '../../components/food/FoodPage'
import { ScreenHeader } from '../../components/ScreenHeader'
import { useCustomFoods, useRecentEntries } from '../../data/foodHooks'
import { FOODS } from '../../data/foods'
import { useToday } from '../../data/hooks'
import { startAmount, unitsText } from '../../domain/food/amount'
import { dayTitle } from '../../domain/food/days'
import { formatAmount, formatInt } from '../../domain/food/numbers'
import { foodOptions, searchFoods, type SearchResult } from '../../domain/food/search'
import { MEALS } from '../../domain/food/totals'
import { amountPath, customFoodPath, dayPath, nextStep, readDayMeal, stepsBack } from '../foodPaths'

/** Debajo del nombre: lo que se comió la última vez o, si nunca, qué es. */
function hint(food: SearchResult): string | undefined {
  if (food.last) {
    // la cantidad con la que se va a abrir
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
  // lo escrito queda en la entrada del historial: al volver de la cantidad sigue ahí
  const [query, setQuery] = useState<string>(() => (state as { buscado?: string } | null)?.buscado ?? '')
  const customs = useCustomFoods()
  // fijo al abrir: a la medianoche la lista no parpadea
  const [openedOn] = useState(today)
  const entries = useRecentEntries(openedOn)
  const options = useMemo(() => customs && foodOptions(FOODS, customs), [customs])
  const results = useMemo(() => options && entries && searchFoods(query, options, entries, openedOn), [query, options, entries, openedOn])

  const target = readDayMeal(params, today)
  if (!target) return <Navigate to="/comida" replace />
  const { day, meal } = target
  const written = /[\p{L}\p{N}]/u.test(query)
  const keepQuery = () => navigate(pathname + search, { replace: true, state: { pasos: stepsBack(state), buscado: query } })

  return (
    <FoodPage>
      <ScreenHeader
        title={`${dayTitle(day, today)} · ${MEALS.find(({ id }) => id === meal)!.label}`}
        back={dayPath(day, today)}
        backLabel="Volver a Comida"
        pop={stepsBack(state) > 0}
      />
      <input
        type="search"
        aria-label="Buscar alimento"
        placeholder="Buscar alimento"
        autoFocus
        autoComplete="off"
        enterKeyHint="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        className="box-border h-[52px] w-full flex-none rounded-xl border border-line bg-surface px-3.5 text-[17px] text-fg focus:border-accent"
      />

      {/* está siempre: un lector anuncia lo que aparece adentro, no el elemento nuevo */}
      <p role="status" className="m-0 text-muted empty:sr-only">{results?.length === 0 && written ? 'No encontramos ese alimento.' : ''}</p>
      {!results ? (
        <p aria-busy="true" className="m-0 text-muted">Cargando…</p>
      ) : results.length === 0 ? (
        !written && <p className="m-0 text-muted">Escribí qué comiste.</p>
      ) : (
        <div className="rounded-2xl border border-line bg-surface">
          <p className="m-0 px-3.5 py-2.5 text-sm text-muted">Calorías cada 100 g</p>
          <ul className="m-0 flex list-none flex-col p-0">
            {results.map((food) => (
              <li key={food.id} className="border-t border-line">
                <Link
                  to={amountPath(day, meal, food.id)}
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
          </ul>
        </div>
      )}

      <Link
        to={customFoodPath(day, meal)}
        // sin resultados, el alimento nuevo arranca con lo escrito como nombre
        state={{ ...nextStep(state), ...(written && results?.length === 0 && { nombre: query.trim() }) }}
        onClick={keepQuery}
        className="flex min-h-14 flex-none items-center gap-3 rounded-xl border border-dashed border-line2 px-3.5 py-2 font-semibold text-fg"
      >
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" className="flex-none text-accent">
          <path d="M12 5v14M5 12h14" />
        </svg>
        No está: cargarlo desde la etiqueta
      </Link>
    </FoodPage>
  )
}
