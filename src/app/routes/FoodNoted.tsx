import { useRef } from 'react'
import { useLocation, useParams } from 'react-router-dom'
import { BackLink } from '../../components/BackLink'
import { AmountForm } from '../../components/food/AmountForm'
import { FoodPage } from '../../components/food/FoodPage'
import { OffSource } from '../../components/food/OffSource'
import { ScreenHeader } from '../../components/ScreenHeader'
import { useFoodEntry } from '../../data/foodHooks'
import { FOODS } from '../../data/foods'
import { useToday } from '../../data/hooks'
import { useRepos } from '../../data/ReposProvider'
import { offCode } from '../../domain/food/barcode'
import { entryAmount, entryOption, originNote } from '../../domain/food/amount'
import { dayTitle } from '../../domain/food/days'
import { MEALS } from '../../domain/food/totals'
import type { FoodEntry } from '../../domain/types'
import { useGoToNotedDay } from '../foodDay'
import { dayPath, stepsBack } from '../foodPaths'

export function FoodNoted() {
  const { id = '' } = useParams()
  const today = useToday()
  const { state } = useLocation()
  const { food } = useRepos()
  const goToNotedDay = useGoToNotedDay()
  const found = useFoodEntry(id)
  // while it is deleted and we leave, do not say that "ya no está"
  const removing = useRef<FoodEntry>()
  const entry = found === null ? removing.current : found

  const header = (title: string, day: string) => (
    <ScreenHeader title={title} back={dayPath(day, today)} backLabel="Volver a Comida" pop={stepsBack(state) > 0} />
  )

  if (!entry) {
    return (
      <FoodPage>
        {header('Anotado', today)}
        {found === undefined ? (
          <p aria-busy="true" className="m-0 text-muted">Cargando…</p>
        ) : (
          <>
            <p className="m-0 text-muted">Ese alimento ya no está.</p>
            <BackLink to="/comida" pop={stepsBack(state) > 0} className="flex h-12 items-center justify-center font-semibold text-accent">
              Volver al día
            </BackLink>
          </>
        )}
      </FoodPage>
    )
  }

  const note = originNote(FOODS.find((f) => f.id === entry.foodId)?.origin, entry.measure)
  const code = offCode(entry.foodId)

  return (
    <FoodPage>
      {header(entry.name, entry.day)}
      <p className="m-0 text-muted">{`${dayTitle(entry.day, today)} · ${MEALS.find(({ id }) => id === entry.meal)?.label ?? 'Otras'}`}</p>
      <AmountForm
        key={entry.id}
        option={entryOption(entry)}
        initial={entryAmount(entry)}
        submitLabel="Guardar"
        onSubmit={async (data) => {
          await food.updateEntry(entry.id, data)
          goToNotedDay(entry.day)
        }}
        onRemove={async () => {
          removing.current = entry
          try {
            await food.removeEntry(entry.id)
          } catch (error) {
            removing.current = undefined
            throw error
          }
          goToNotedDay(entry.day)
        }}
      >
        {note && <p className="m-0 text-sm text-muted">{note}</p>}
        {code !== undefined && <OffSource code={code} />}
      </AmountForm>
    </FoodPage>
  )
}
