import { useState } from 'react'
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { BackLink } from '../../components/BackLink'
import { AmountForm } from '../../components/food/AmountForm'
import { FoodPage } from '../../components/food/FoodPage'
import { OffSource } from '../../components/food/OffSource'
import { ScreenHeader } from '../../components/ScreenHeader'
import { useDietDay } from '../../data/dietHooks'
import { useCustomFoods, useEntriesOf, useRecentEntries } from '../../data/foodHooks'
import { FOODS } from '../../data/foods'
import { useToday } from '../../data/hooks'
import { useRepos } from '../../data/ReposProvider'
import { offCode } from '../../domain/food/barcode'
import { keptAmount, originNote, startAmount, type Amount } from '../../domain/food/amount'
import { findItem, ITEM_GONE, itemData, itemFrom, itemOption } from '../../domain/food/diet'
import { fallbackName } from '../../domain/food/offProduct'
import { foodOptions, offEntryOption, recentOptions } from '../../domain/food/search'
import { useGoToNotedDay } from '../foodDay'
import { customFoodPath, dayPath, nextStep, readTarget, stepsBack, targetAddPath, targetCustomPath } from '../foodPaths'
import { targetTitle, useLeaveDiet } from '../useTarget'
import type { Carried, FromCode } from './FoodBarcode'

export function FoodAmount() {
  const today = useToday()
  const [params] = useSearchParams()
  const { pathname, search, state } = useLocation()
  const navigate = useNavigate()
  const { food, diet } = useRepos()
  const goToNotedDay = useGoToNotedDay()
  const leaveDiet = useLeaveDiet()
  const customs = useCustomFoods()
  // fixed on opening: with today's, at midnight it would be read again and the form would start from scratch
  const [openedOn] = useState(today)
  const entries = useRecentEntries(openedOn)

  const target = readTarget(pathname, params, today)
  const id = params.get('alimento')
  // from the diet guide: it starts with the planned amount of that line
  const itemId = target?.kind === 'entry' ? params.get('item') : null
  const planned = useDietDay(itemId === null ? '' : params.get('dieta') ?? '')
  // a scanned one is not saved as a food: it comes from the lookup or from what was already logged
  const code = id === null ? undefined : offCode(id)
  const eaten = useEntriesOf(code === undefined ? [] : [id!])
  if (!target || id === null) return <Navigate to="/comida" replace />

  const item = itemId === null || !planned ? undefined : findItem(planned, itemId)?.item
  const fromPlan = itemId !== null
  const options = customs && foodOptions(FOODS, customs)
  const listed = options?.find((o) => o.id === id)
  // a food in the diet that no longer exists is used with the line's copy
  const consulted = (state as Carried | null)?.producto
  const product = consulted?.option.id === id ? consulted : undefined
  const fromItem = item?.foodId === id ? itemOption(item) : undefined
  const option = listed ?? fromItem ?? product?.option ?? (eaten && offEntryOption(eaten))
  const header = (title: string) => (
    <ScreenHeader
      title={title}
      back={target.kind === 'entry' && fromPlan ? dayPath(target.day, today) : targetAddPath(target)}
      backLabel={fromPlan ? 'Volver a Comida' : 'Volver a la búsqueda'}
      pop={stepsBack(state) > 0}
    />
  )

  // before saying it is no longer there, what was logged has to have been read
  if (!options || !entries || (fromPlan && planned === undefined) || (!option && eaten === undefined)) {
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
  // what was typed stays in the history entry while the food is being edited
  const kept = (state as { cantidad?: Amount } | null)?.cantidad
  const keep = (amount: Amount) => navigate(pathname + search, { replace: true, state: { pasos: stepsBack(state), cantidad: amount } })

  return (
    <FoodPage>
      {header(option.name)}
      <p className="m-0 text-muted">{targetTitle(target, today)}</p>
      <AmountForm
        // if a custom food's portion is changed, the amount is built again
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
            {code !== undefined && (
              <OffSource code={code} per100={{ kcal: option.kcal, measure: option.measure }}
                doubtful={!fromItem && product?.doubtful}>
                {target.kind === 'entry' && !fromPlan && (
                  <Link
                    to={customFoodPath(target.day, target.meal)}
                    replace
                    state={{ pasos: stepsBack(state), codigo: code,
                      ...(option.name !== fallbackName(code) && { nombre: option.name }) } satisfies FromCode}
                    className="flex h-12 items-center justify-center text-base font-semibold text-accent"
                  >
                    No coincide: cargarlo yo
                  </Link>
                )}
              </OffSource>
            )}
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
