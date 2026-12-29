import { useState } from 'react'
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { BackLink } from '../../components/BackLink'
import { AmountForm } from '../../components/food/AmountForm'
import { FoodPage } from '../../components/food/FoodPage'
import { ScreenHeader } from '../../components/ScreenHeader'
import { useCustomFoods, useRecentEntries } from '../../data/foodHooks'
import { FOODS } from '../../data/foods'
import { useToday } from '../../data/hooks'
import { useRepos } from '../../data/ReposProvider'
import { keptAmount, originNote, startAmount, type Amount } from '../../domain/food/amount'
import { dayTitle } from '../../domain/food/days'
import { foodOptions, recentOptions } from '../../domain/food/search'
import { MEALS } from '../../domain/food/totals'
import { useGoToNotedDay } from '../foodDay'
import { addPath, customFoodPath, nextStep, readDayMeal, stepsBack } from '../foodPaths'

export function FoodAmount() {
  const today = useToday()
  const [params] = useSearchParams()
  const { pathname, search, state } = useLocation()
  const navigate = useNavigate()
  const { food } = useRepos()
  const goToNotedDay = useGoToNotedDay()
  const customs = useCustomFoods()
  // fijo al abrir: con el de hoy, a la medianoche se volvería a leer y el formulario arrancaría de cero
  const [openedOn] = useState(today)
  const entries = useRecentEntries(openedOn)

  const target = readDayMeal(params, today)
  const id = params.get('alimento')
  if (!target || id === null) return <Navigate to="/comida" replace />
  const { day, meal } = target

  const options = customs && foodOptions(FOODS, customs)
  const option = options?.find((o) => o.id === id)
  const header = (title: string) => (
    <ScreenHeader title={title} back={addPath(day, meal)} backLabel="Volver a la búsqueda" pop={stepsBack(state) > 0} />
  )

  if (!options || !entries) {
    return <FoodPage>{header('Cantidad')}<p aria-busy="true" className="m-0 text-muted">Cargando…</p></FoodPage>
  }
  if (!option) {
    return (
      <FoodPage>
        {header('Cantidad')}
        <p className="m-0 text-muted">Ese alimento ya no está.</p>
        <BackLink to={addPath(day, meal)} pop={stepsBack(state) > 0} className="flex h-12 items-center justify-center font-semibold text-accent">
          Buscar otro
        </BackLink>
      </FoodPage>
    )
  }

  const last = recentOptions(entries, [option], openedOn)[0]?.last
  const note = originNote(option.origin, option.measure)
  // lo escrito queda en la entrada del historial mientras se edita el alimento
  const kept = (state as { cantidad?: Amount } | null)?.cantidad
  const keep = (cantidad: Amount) => navigate(pathname + search, { replace: true, state: { pasos: stepsBack(state), cantidad } })

  return (
    <FoodPage>
      {header(option.name)}
      <p className="m-0 text-muted">{`${dayTitle(day, today)} · ${MEALS.find(({ id }) => id === meal)!.label}`}</p>
      <AmountForm
        // si a un propio le cambian la porción, la cantidad se arma de nuevo
        key={`${option.id}/${option.unitGrams}`}
        option={option}
        initial={(kept && keptAmount(kept, option)) ?? startAmount(option, last)}
        submitLabel="Anotar"
        onSubmit={async (data) => {
          await food.addEntry({ ...data, day, meal })
          goToNotedDay(day)
        }}
      >
        {(typed) => (
          <>
            {note && <p className="m-0 text-sm text-muted">{note}</p>}
            {!option.origin && (
              <Link
                to={customFoodPath(day, meal, option.id)}
                state={nextStep(state)}
                onClick={() => typed && keep(typed)}
                className="flex h-12 items-center justify-center font-semibold text-accent"
              >
                Editar este alimento
              </Link>
            )}
          </>
        )}
      </AmountForm>
    </FoodPage>
  )
}
