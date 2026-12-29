import { useState } from 'react'
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { BackLink } from '../../components/BackLink'
import { AmountForm } from '../../components/food/AmountForm'
import { FoodPage } from '../../components/food/FoodPage'
import { ScreenHeader } from '../../components/ScreenHeader'
import { useDietDay } from '../../data/dietHooks'
import { useCustomFoods, useRecentEntries } from '../../data/foodHooks'
import { FOODS } from '../../data/foods'
import { useToday } from '../../data/hooks'
import { useRepos } from '../../data/ReposProvider'
import { keptAmount, originNote, startAmount, type Amount } from '../../domain/food/amount'
import { findItem, ITEM_GONE, itemData, itemFrom, itemOption } from '../../domain/food/diet'
import { foodOptions, recentOptions } from '../../domain/food/search'
import { useGoToNotedDay } from '../foodDay'
import { dayPath, nextStep, readTarget, stepsBack, targetAddPath, targetCustomPath } from '../foodPaths'
import { targetTitle, useLeaveDiet } from '../useTarget'

export function FoodAmount() {
  const today = useToday()
  const [params] = useSearchParams()
  const { pathname, search, state } = useLocation()
  const navigate = useNavigate()
  const { food, diet } = useRepos()
  const goToNotedDay = useGoToNotedDay()
  const leaveDiet = useLeaveDiet()
  const customs = useCustomFoods()
  // fijo al abrir: con el de hoy, a la medianoche se volvería a leer y el formulario arrancaría de cero
  const [openedOn] = useState(today)
  const entries = useRecentEntries(openedOn)

  const target = readTarget(pathname, params, today)
  const id = params.get('alimento')
  // desde la guía de la dieta: arranca con la cantidad planeada de ese renglón
  const itemId = target?.kind === 'entry' ? params.get('item') : null
  const planned = useDietDay(itemId === null ? '' : params.get('dieta') ?? '')
  if (!target || id === null) return <Navigate to="/comida" replace />

  const item = itemId === null || !planned ? undefined : findItem(planned, itemId)?.item
  const fromPlan = itemId !== null
  const options = customs && foodOptions(FOODS, customs)
  const listed = options?.find((o) => o.id === id)
  // un alimento de la dieta que ya no existe se usa con la copia del renglón
  const option = listed ?? (item?.foodId === id ? itemOption(item) : undefined)
  const header = (title: string) => (
    <ScreenHeader
      title={title}
      back={target.kind === 'entry' && fromPlan ? dayPath(target.day, today) : targetAddPath(target)}
      backLabel={fromPlan ? 'Volver a Comida' : 'Volver a la búsqueda'}
      pop={stepsBack(state) > 0}
    />
  )

  if (!options || !entries || (fromPlan && planned === undefined)) {
    return <FoodPage>{header('Cantidad')}<p aria-busy="true" className="m-0 text-muted">Cargando…</p></FoodPage>
  }
  if ((fromPlan && !item) || !option) {
    const gone = fromPlan && !item ? ITEM_GONE : 'Ese alimento ya no está.'
    const back = target.kind === 'entry' && fromPlan ? dayPath(target.day, today) : targetAddPath(target)
    return (
      <FoodPage>
        {header('Cantidad')}
        <p className="m-0 text-muted">{gone}</p>
        <BackLink to={back} pop={stepsBack(state) > 0} className="flex h-12 items-center justify-center font-semibold text-accent">
          {fromPlan ? 'Volver al día' : 'Buscar otro'}
        </BackLink>
      </FoodPage>
    )
  }

  const last = recentOptions(entries, [option], openedOn)[0]?.last
  const plan = item && itemData(item, options).data
  const note = originNote(option.origin, option.measure)
  // lo escrito queda en la entrada del historial mientras se edita el alimento
  const kept = (state as { cantidad?: Amount } | null)?.cantidad
  const keep = (cantidad: Amount) => navigate(pathname + search, { replace: true, state: { pasos: stepsBack(state), cantidad } })

  return (
    <FoodPage>
      {header(option.name)}
      <p className="m-0 text-muted">{targetTitle(target, today)}</p>
      <AmountForm
        // si a un propio le cambian la porción, la cantidad se arma de nuevo
        key={`${option.id}/${option.unitGrams}`}
        option={option}
        initial={(kept && keptAmount(kept, option)) ?? startAmount(option, plan ?? last)}
        submitLabel={target.kind === 'entry' ? 'Anotar' : 'Agregar a la dieta'}
        onSubmit={async (data) => {
          if (target.kind === 'entry') {
            await food.addEntry({ ...data, day: target.day, meal: target.meal })
            goToNotedDay(target.day)
            return
          }
          await diet.addItems(target.dietId, target.meal, target.optionId, [itemFrom(data)])
          return leaveDiet
        }}
      >
        {(typed) => (
          <>
            {note && <p className="m-0 text-sm text-muted">{note}</p>}
            {listed && !listed.origin && (
              <Link
                to={targetCustomPath(target, listed.id)}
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
