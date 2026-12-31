import { useEffect, useId, useState } from 'react'
import { Link } from 'react-router-dom'
import { dietItemPath, nextStep, targetAddPath } from '../../app/foodPaths'
import { useDietAction } from '../../app/useDietAction'
import { useDraft } from '../../app/useDraft'
import { useCustomFoods } from '../../data/foodHooks'
import { FOODS } from '../../data/foods'
import { useRepos } from '../../data/ReposProvider'
import { NAME_MAX, OPTION_GONE, optionsOf } from '../../domain/food/diet'
import { foodOptions, type FoodOption } from '../../domain/food/search'
import { MEALS, type Meal } from '../../domain/food/totals'
import type { DietDay, DietItem, DietOption } from '../../domain/types'
import { plannedLine } from './planned'
import { dietButton, WriteBox } from './WriteBox'

/** Takes over the screen while there is an open field; returns how to release it. */
export type Hold = () => () => void

/** The four meals of a day type. Without `day` there is none yet: it is created with the first food. */
export function DietEditor({ day, onWriting }: { day?: DietDay; onWriting?: Hold }) {
  const customs = useCustomFoods()
  const options = customs ? foodOptions(FOODS, customs) : []
  return <>{MEALS.map(({ id, label }) => <MealEditor key={id} meal={id} label={label} day={day} options={options} onWriting={onWriting} />)}</>
}

/** Where one is writing: it gets fixed on tapping "Escribir", so a change arriving from outside does not move it. */
type Writing = { dietId: string; number: number }
/** An option on screen. Without `option`: the one that does not exist yet, or the one deleted while typing. */
type Block = { key: string; number: number; option?: DietOption }

type MealProps = { meal: Meal; label: string; day?: DietDay; options: FoodOption[]; onWriting?: Hold }

function MealEditor({ meal, label, day, options, onWriting }: MealProps) {
  const titleId = useId()
  const { diet } = useRepos()
  const list = day ? optionsOf(day, meal) : []
  // by option (`'new'` the one that does not exist yet): each open field's block is rendered until it is closed
  const [writing, setWriting] = useState<Record<string, Writing>>({})
  // how many options there were on tapping "Otra opción": the new one is only born with its first food
  const [addingFrom, setAddingFrom] = useState<number>()
  const adding = list.length > 0 && addingFrom === list.length
  const { failure, run } = useDietAction()
  const busy = Object.keys(writing).length > 0
  useEffect(() => (busy ? onWriting?.() : undefined), [busy])

  const blocks: Block[] = list.map((option, index) => ({ key: option.id, number: index + 1, option }))
  const gone = Object.entries(writing).filter(([key]) => key !== 'new' && !list.some((o) => o.id === key))
  for (const [key, { number }] of gone) blocks.splice(number - 1, 0, { key, number })
  if (writing.new || adding || blocks.length === 0) blocks.push({ key: 'new', number: blocks.length + 1 })
  const titled = blocks.length > 1

  const close = (key: string) => setWriting(({ [key]: _, ...rest }) => rest)

  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-2.5 rounded-2xl border border-line bg-surface p-3.5">
      <h2 id={titleId} className="m-0 font-display text-xl font-bold">{label}</h2>
      {blocks.map(({ key, number, option }) => {
        const group = option !== undefined || titled
        return (
          // a single element type per block: if it changed, the open field would be rebuilt
          <div key={key} role={group ? 'group' : undefined} aria-label={group ? `Opción ${number}` : undefined} className={`flex flex-col gap-2 ${titled && number > 1 ? 'border-t border-line pt-2.5' : ''}`}>
            {titled && <h3 className="m-0 text-base font-bold">{`Opción ${number}`}</h3>}
            {titled && option && <OptionName day={day!} option={option} />}
            {option && (
              <ul className="m-0 flex list-none flex-col p-0">
                {option.items.map((item) => <ItemRow key={item.id} dietId={day!.id} item={item} options={options} />)}
              </ul>
            )}
            <Adders
              meal={meal}
              dietId={writing[key]?.dietId ?? day?.id ?? 'new'}
              optionId={key}
              writing={key in writing}
              gone={key !== 'new' && !option}
              onWrite={() => setWriting((all) => ({ ...all, [key]: { dietId: day?.id ?? 'new', number } }))}
              onClose={() => close(key)}
            />
            {option && list.length > 1 && <Confirm label="Borrar esta opción" confirm="Tocá otra vez para borrar" onConfirm={() => void run(() => diet.removeOption(day!.id, option.id))} />}
          </div>
        )
      })}
      {list.length > 0 && !adding && (
        <button type="button" onClick={() => setAddingFrom(list.length)} className="flex h-11 items-center justify-center font-semibold text-accent">
          Otra opción
        </button>
      )}
      {failure && <p role="alert" className="m-0 text-sm font-semibold text-warn">{failure}</p>}
    </section>
  )
}

type AddersProps = { meal: Meal; dietId: string; optionId: string; writing: boolean; gone: boolean; onWrite(): void; onClose(): void }

/** "Escribir" and "Buscar alimento" over an option, or over a new one. */
function Adders({ meal, dietId, optionId, writing, gone, onWrite, onClose }: AddersProps) {
  const { diet } = useRepos()
  const { failure, run } = useDietAction()
  const message = gone ? OPTION_GONE : failure
  return (
    <div className="flex flex-col gap-2">
      {writing ? (
        <WriteBox onAdd={(items) => run(() => diet.addItems(dietId, meal, optionId, items))} onClose={onClose} />
      ) : (
        <div className="flex gap-2">
          <button type="button" onClick={onWrite} className={dietButton}>Escribir</button>
          <Link to={targetAddPath({ kind: 'diet', dietId, meal, optionId })} state={nextStep(null)} className={dietButton}>Buscar alimento</Link>
        </div>
      )}
      {message && <p role="alert" className="m-0 text-sm font-semibold text-warn">{message}</p>}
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

/** A button that deletes: it asks for a second tap. */
export function Confirm({ label, confirm, onConfirm }: { label: string; confirm: string; onConfirm(): void }) {
  const [asking, setAsking] = useState(false)
  return (
    <button type="button" onClick={() => (asking ? onConfirm() : setAsking(true))} onBlur={() => setAsking(false)} className="flex h-11 items-center justify-center font-semibold text-warn">
      {asking ? confirm : label}
    </button>
  )
}
