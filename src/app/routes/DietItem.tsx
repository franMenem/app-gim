import { useRef, useState, type FormEvent } from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'
import { BackLink } from '../../components/BackLink'
import { AmountForm } from '../../components/food/AmountForm'
import { FoodPage } from '../../components/food/FoodPage'
import { OffSource } from '../../components/food/OffSource'
import { SaveFooter, useSaving } from '../../components/food/Saving'
import { ScreenHeader } from '../../components/ScreenHeader'
import { useDietDay } from '../../data/dietHooks'
import { useCustomFoods } from '../../data/foodHooks'
import { FOODS } from '../../data/foods'
import { useRepos } from '../../data/ReposProvider'
import { offCode } from '../../domain/food/barcode'
import { startAmount } from '../../domain/food/amount'
import { findItem, ITEM_GONE, itemData, itemFrom, itemOption, LINE_MAX } from '../../domain/food/diet'
import { foodOptions } from '../../domain/food/search'
import type { DietItem as Item } from '../../domain/types'
import { DIET_PATH, stepsBack } from '../foodPaths'
import { mealLabel, useLeaveDiet } from '../useTarget'

const REMOVE = { removeText: 'Sacar de la dieta', confirmText: 'Tocá otra vez para sacar' }

/** A line of the diet: with an amount the amount is changed; without it, the text. */
export function DietItem() {
  const [params] = useSearchParams()
  const { state } = useLocation()
  const dietId = params.get('dieta') ?? ''
  const itemId = params.get('item') ?? ''
  const day = useDietDay(dietId)
  const customs = useCustomFoods()
  const { diet } = useRepos()
  const leave = useLeaveDiet()
  // while it is removed and we leave, do not say that "ya no está"
  const removing = useRef<ReturnType<typeof findItem>>()
  const found = (day ? findItem(day, itemId) : undefined) ?? removing.current
  const pop = stepsBack(state) > 0
  const header = (title: string) => <ScreenHeader title={title} back={DIET_PATH} backLabel="Volver a tu dieta" pop={pop} />

  if (day === undefined || !customs) {
    return <FoodPage>{header('Tu dieta')}<p aria-busy="true" className="m-0 text-muted">Cargando…</p></FoodPage>
  }
  if (!found) {
    return (
      <FoodPage>
        {header('Tu dieta')}
        <p className="m-0 text-muted">{ITEM_GONE}</p>
        <BackLink to={DIET_PATH} pop={pop} className="flex h-12 items-center justify-center font-semibold text-accent">Ir a tu dieta</BackLink>
      </FoodPage>
    )
  }

  const { item, meal } = found
  const save = async (next: Item) => {
    await diet.updateItem(dietId, next)
    return leave
  }
  const remove = async () => {
    removing.current = found
    try {
      await diet.removeItem(dietId, item.id)
    } catch (error) {
      removing.current = undefined
      throw error
    }
    return leave
  }

  if (item.foodId === undefined) {
    return (
      <FoodPage>
        {header('Alimento')}
        <p className="m-0 text-muted">{`Tu dieta · ${mealLabel(meal)}`}</p>
        <TextForm key={item.id} item={item} onSave={save} onRemove={remove} />
      </FoodPage>
    )
  }

  const option = foodOptions(FOODS, customs).find((o) => o.id === item.foodId) ?? itemOption(item)
  const code = offCode(item.foodId)
  return (
    <FoodPage>
      {header(option.name)}
      <p className="m-0 text-muted">{`Tu dieta · ${mealLabel(meal)}`}</p>
      <AmountForm
        key={`${item.id}/${option.unitGrams}`}
        option={option}
        initial={startAmount(option, itemData(item, [option]).data)}
        submitLabel="Guardar"
        onSubmit={(data) => save({ ...itemFrom(data), id: item.id })}
        onRemove={remove}
        {...REMOVE}
      >
        {code !== undefined && <OffSource code={code} per100={{ kcal: option.kcal, measure: option.measure }} />}
      </AmountForm>
    </FoodPage>
  )
}

function TextForm({ item, onSave, onRemove }: { item: Item; onSave(next: Item): Promise<() => void>; onRemove(): Promise<() => void> }) {
  const [text, setText] = useState(item.name)
  const saving = useSaving()
  const name = text.trim()
  function submit(event: FormEvent) {
    event.preventDefault()
    if (name) void saving.run(() => onSave({ id: item.id, name }))
  }
  return (
    <form onSubmit={submit} noValidate className="flex flex-1 flex-col gap-4">
      <input
        aria-label="Alimento"
        value={text}
        maxLength={LINE_MAX}
        autoComplete="off"
        onChange={(e) => {
          setText(e.target.value)
          saving.setConfirming(false)
        }}
        className="box-border h-[52px] w-full rounded-xl border border-line bg-surface px-3.5 text-[17px] text-fg focus:border-accent"
      />
      <SaveFooter saving={saving} submitLabel="Guardar" disabled={!name} onRemove={() => void saving.run(onRemove)} {...REMOVE} />
    </form>
  )
}
