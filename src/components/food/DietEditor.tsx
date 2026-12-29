import { useId, useState } from 'react'
import { Link } from 'react-router-dom'
import { dietItemPath, nextStep, targetAddPath } from '../../app/foodPaths'
import { useDietAction } from '../../app/useDietAction'
import { useDraft } from '../../app/useDraft'
import { useCustomFoods } from '../../data/foodHooks'
import { FOODS } from '../../data/foods'
import { useRepos } from '../../data/ReposProvider'
import { NAME_MAX, optionsOf } from '../../domain/food/diet'
import { foodOptions, type FoodOption } from '../../domain/food/search'
import { MEALS, type Meal } from '../../domain/food/totals'
import type { DietDay, DietItem, DietOption } from '../../domain/types'
import { plannedLine } from './planned'
import { dietButton, WriteBox } from './WriteBox'

/** Las cuatro comidas de un tipo de día. Sin `day` todavía no hay ninguno: se crea con el primer alimento. */
export function DietEditor({ day }: { day?: DietDay }) {
  const customs = useCustomFoods()
  const options = customs ? foodOptions(FOODS, customs) : []
  return <>{MEALS.map(({ id, label }) => <MealEditor key={id} meal={id} label={label} day={day} options={options} />)}</>
}

function MealEditor({ meal, label, day, options }: { meal: Meal; label: string; day?: DietDay; options: FoodOption[] }) {
  const titleId = useId()
  const { diet } = useRepos()
  const list = day ? optionsOf(day, meal) : []
  // cuántas opciones había al tocar "Otra opción": la nueva nace recién con su primer alimento
  const [addingFrom, setAddingFrom] = useState<number>()
  const adding = list.length > 0 && addingFrom === list.length
  const { failure, run } = useDietAction()
  const several = list.length + (adding ? 1 : 0) > 1
  const dietId = day?.id ?? 'new'

  const adders = (optionId: string) => <Adders meal={meal} dietId={dietId} optionId={optionId} />

  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-2.5 rounded-2xl border border-line bg-surface p-3.5">
      <h2 id={titleId} className="m-0 font-display text-xl font-bold">{label}</h2>
      {list.length === 0 && adders('new')}
      {list.map((option, index) => (
        <OptionEditor key={option.id} day={day!} option={option} number={index + 1} titled={several} options={options}>
          {adders(option.id)}
          {list.length > 1 && <Confirm label="Borrar esta opción" confirm="Tocá otra vez para borrar" onConfirm={() => void run(() => diet.removeOption(day!.id, option.id))} />}
        </OptionEditor>
      ))}
      {adding && (
        <div role="group" aria-label={`Opción ${list.length + 1}`} className="flex flex-col gap-2 border-t border-line pt-2.5">
          <h3 className="m-0 text-base font-bold">{`Opción ${list.length + 1}`}</h3>
          {adders('new')}
        </div>
      )}
      {list.length > 0 && !adding && (
        <button type="button" onClick={() => setAddingFrom(list.length)} className="flex h-11 items-center justify-center font-semibold text-accent">
          Otra opción
        </button>
      )}
      {failure && <p role="alert" className="m-0 text-sm font-semibold text-warn">{failure}</p>}
    </section>
  )
}

/** "Escribir" y "Buscar alimento" sobre una opción, o sobre una nueva. */
function Adders({ meal, dietId, optionId }: { meal: Meal; dietId: string; optionId: string }) {
  const { diet } = useRepos()
  const [writing, setWriting] = useState(false)
  const { failure, run } = useDietAction()
  return (
    <div className="flex flex-col gap-2">
      {writing ? (
        <WriteBox onAdd={(items) => run(() => diet.addItems(dietId, meal, optionId, items))} onClose={() => setWriting(false)} />
      ) : (
        <div className="flex gap-2">
          <button type="button" onClick={() => setWriting(true)} className={dietButton}>Escribir</button>
          <Link to={targetAddPath({ kind: 'diet', dietId, meal, optionId })} state={nextStep(null)} className={dietButton}>Buscar alimento</Link>
        </div>
      )}
      {failure && <p role="alert" className="m-0 text-sm font-semibold text-warn">{failure}</p>}
    </div>
  )
}

type OptionProps = { day: DietDay; option: DietOption; number: number; titled: boolean; options: FoodOption[]; children: React.ReactNode }

function OptionEditor({ day, option, number, titled, options, children }: OptionProps) {
  return (
    <div role="group" aria-label={`Opción ${number}`} className={`flex flex-col gap-2 ${titled && number > 1 ? 'border-t border-line pt-2.5' : ''}`}>
      {titled && (
        <>
          <h3 className="m-0 text-base font-bold">{`Opción ${number}`}</h3>
          <OptionName day={day} option={option} />
        </>
      )}
      <ul className="m-0 flex list-none flex-col p-0">
        {option.items.map((item) => <ItemRow key={item.id} dietId={day.id} item={item} options={options} />)}
      </ul>
      {children}
    </div>
  )
}

function OptionName({ day, option }: { day: DietDay; option: DietOption }) {
  const { diet } = useRepos()
  const { failure, run } = useDietAction()
  const field = useDraft(option.name ?? '', async (text) => {
    if (!(await run(() => diet.setOptionName(day.id, option.id, text.trim())))) throw new Error('sin guardar')
  })
  return (
    <label className="flex flex-col gap-1 text-sm font-semibold text-soft">
      Nombre
      <input
        value={field.value}
        maxLength={NAME_MAX}
        autoComplete="off"
        onChange={(e) => field.change(e.target.value)}
        onBlur={field.commit}
        className="box-border h-11 w-full rounded-xl border border-line bg-surface px-3.5 text-[17px] text-fg focus:border-accent"
      />
      {failure && <span role="alert" className="text-warn">{failure}</span>}
    </label>
  )
}

function ItemRow({ dietId, item, options }: { dietId: string; item: DietItem; options: FoodOption[] }) {
  const { name, amount, kcal } = plannedLine(item, options)
  return (
    <li>
      <Link to={dietItemPath(dietId, item.id)} state={nextStep(null)} className="flex min-h-11 items-center gap-3 text-[15px] text-fg">
        <span className="min-w-0 flex-1 break-words">
          {name}
          {amount && <span className="text-muted">{` · ${amount}`}</span>}
        </span>
        {kcal !== undefined && <span className="flex-none tabular-nums">{kcal}</span>}
        <span aria-hidden="true" className="flex-none text-muted">›</span>
      </Link>
    </li>
  )
}

/** Un botón que borra: pide un segundo toque. */
export function Confirm({ label, confirm, onConfirm }: { label: string; confirm: string; onConfirm(): void }) {
  const [asking, setAsking] = useState(false)
  return (
    <button type="button" onClick={() => (asking ? onConfirm() : setAsking(true))} onBlur={() => setAsking(false)} className="flex h-11 items-center justify-center font-semibold text-warn">
      {asking ? confirm : label}
    </button>
  )
}
