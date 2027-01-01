import { useId, useRef, useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { FoodPage } from '../../components/food/FoodPage'
import { LabelPhoto } from '../../components/food/LabelPhoto'
import { SaveFooter, useSaving } from '../../components/food/Saving'
import { Segmented } from '../../components/food/Segmented'
import { ScreenHeader } from '../../components/ScreenHeader'
import { useCloudContext } from '../../data/cloudContext'
import { useCustomFoods } from '../../data/foodHooks'
import { useToday } from '../../data/hooks'
import { useRepos } from '../../data/ReposProvider'
import { customDraft, validateCustomFood, type CustomDraft, type CustomFoodData } from '../../domain/food/customFood'
import { applyReading, type LabelResult, type UnreadField } from '../../domain/food/labelReading'
import type { CustomFood } from '../../domain/types'
import { useGoToSearch } from '../foodDay'
import { readTarget, stepsBack, targetAddPath, targetAmountPath, type Target } from '../foodPaths'
import type { FromCode } from './FoodBarcode'

const GONE = 'Ese alimento ya no está.'

export function FoodCustom() {
  const today = useToday()
  const [params] = useSearchParams()
  const { id } = useParams()
  const { pathname, state } = useLocation()
  const customs = useCustomFoods()
  const goToSearch = useGoToSearch()
  // it keeps the first thing it read: what changes or gets deleted underneath does not overwrite what was typed
  const opened = useRef<CustomFood>()

  const target = readTarget(pathname, params, today)
  if (!target) return <Navigate to="/comida" replace />
  const pop = stepsBack(state) > 0

  if (id === undefined) {
    return (
      <FoodPage>
        <ScreenHeader title="Alimento nuevo" back={targetAddPath(target)} backLabel="Volver a la búsqueda" pop={pop} />
        <CustomForm target={target} />
      </FoodPage>
    )
  }

  // on going from editing one to editing another, the first one does not count
  if (opened.current?.id !== id) opened.current = customs?.find((food) => food.id === id)
  return (
    <FoodPage>
      <ScreenHeader title="Editar alimento" back={targetAmountPath(target, id)} backLabel="Volver a la cantidad" pop={pop} />
      {opened.current ? (
        <CustomForm key={id} target={target} food={opened.current} />
      ) : !customs ? (
        <p aria-busy="true" className="m-0 text-muted">Cargando…</p>
      ) : (
        <>
          <p className="m-0 text-muted">{GONE}</p>
          <Link
            to={targetAddPath(target)}
            replace
            onClick={(e) => {
              e.preventDefault()
              goToSearch(targetAddPath(target))
            }}
            className="flex h-12 items-center justify-center font-semibold text-accent"
          >
            Buscar otro
          </Link>
        </>
      )}
    </FoodPage>
  )
}

type Field = 'name' | 'portion' | 'kcal' | 'protein'

/** The label form. Without `food`, it is a new one. */
function CustomForm({ target, food }: { target: Target; food?: CustomFood }) {
  const repo = useRepos().food
  const navigate = useNavigate()
  const { state } = useLocation()
  // it comes from scanning: the food stays associated with that code
  const code = food ? undefined : (state as FromCode | null)?.codigo
  const [draft, setDraft] = useState<CustomDraft>(() => (food
    ? customDraft(food)
    // it starts per portion: if the selector is not looked at, it asks for the size instead of taking the numbers per
    // 100
    : { name: (state as { nombre?: string } | null)?.nombre ?? '', basis: 'portion', portion: '', kcal: '', protein: '', measure: 'g' }))
  const [error, setError] = useState<{ field: Field; error: string }>()
  const saving = useSaving()
  const goToSearch = useGoToSearch()
  // if this is stale, the server answers 403
  const owner = useCloudContext().account?.isOwner
  const [reading, setReading] = useState(false)
  const [unread, setUnread] = useState<UnreadField[]>([])

  function onReading(result: LabelResult) {
    setDraft((now) => applyReading(now, result).draft)
    setUnread(applyReading(draft, result).unread)
    setError(undefined)
    saving.setConfirming(false)
  }

  const change = (more: Partial<CustomDraft>) => {
    setDraft({ ...draft, ...more })
    setUnread((fields) => fields.filter((field) => !(field in more)))
    setError(undefined)
    saving.setConfirming(false)
  }

  // deleted on another device: trying again is useless
  const explain = async () =>
    (food && (await repo.customFood(food.id).then((found) => !found, () => false)) ? GONE : undefined)

  async function save(data: CustomFoodData) {
    const { id } = await (code === undefined ? repo.saveCustomFood(data, food?.id) : repo.saveFoodForCode(data, code))
    const steps = stepsBack(state)
    // in both cases "back" does not return to the form
    return food && steps > 0
      ? () => navigate(-1)
      : () => navigate(targetAmountPath(target, id), { replace: true, state: { pasos: steps } })
  }

  async function remove(id: string) {
    await repo.removeCustomFood(id)
    return () => goToSearch(targetAddPath(target))
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    saving.clearFailure()
    const result = validateCustomFood(draft)
    if (result.ok) return void saving.run(() => save(result.food), explain)
    setError(result)
    ;(event.currentTarget.elements.namedItem(result.field) as HTMLInputElement).focus()
  }

  const per = draft.basis === 'portion' ? 'por porción' : `cada 100 ${draft.measure}`
  const field = (name: Field) => ({
    name,
    value: draft[name],
    onChange: (value: string) => change({ [name]: value }),
    error: error?.field === name ? error.error : undefined,
    unread: draft[name] === '' && unread.some((field) => field === name),
  })

  return (
    <>
    {code !== undefined && <p className="m-0 text-muted">{`Código ${code}`}</p>}
    {owner && <LabelPhoto onReading={onReading} onBusy={setReading} />}
    {/* while reading it stays mounted and hidden, keeping what was typed. A `hidden` attribute would lose to `flex` */}
    <form onSubmit={submit} noValidate className={reading ? 'hidden' : 'flex flex-1 flex-col gap-4'}>
      <TextField label="Nombre" {...field('name')} />
      <Segmented
        label="Sólido o líquido"
        value={draft.measure}
        options={[['g', 'Sólido (g)'], ['ml', 'Líquido (ml)']]}
        onChange={(measure) => change({ measure })}
      />
      <div role="group" aria-labelledby="label-states" className="flex flex-col gap-1.5">
        <span id="label-states" className="text-sm font-semibold text-soft">La etiqueta dice los valores</span>
        <Segmented
          value={draft.basis}
          options={[['hundred', `Cada 100 ${draft.measure}`], ['portion', 'Por porción']]}
          onChange={(basis) => change({ basis })}
        />
      </div>
      <TextField label={`Tamaño de la porción${draft.basis === 'portion' ? '' : ' (opcional)'}`} unit={draft.measure} decimal {...field('portion')} />
      <TextField label={`Calorías ${per}`} unit="kcal" hint="Usá kcal, no kJ." decimal {...field('kcal')} />
      <TextField label={`Proteínas ${per} (opcional)`} unit="g" decimal {...field('protein')} />
      <p className="m-0 text-sm text-muted">Queda guardado en tu cuenta para la próxima.</p>

      <SaveFooter saving={saving} submitLabel="Guardar" onRemove={food && (() => void saving.run(() => remove(food.id), explain))} />
    </form>
    </>
  )
}

const inputClass = 'box-border h-[52px] w-full min-w-0 rounded-xl border border-line bg-surface px-3.5 text-[17px] text-fg focus:border-accent aria-[invalid=true]:border-warn'

type TextFieldProps = {
  label: string
  name: Field
  value: string
  onChange(value: string): void
  error?: string
  unit?: string
  hint?: string
  decimal?: boolean
  /** The photo did not give it. */
  unread?: boolean
}

function TextField({ label, name, value, onChange, error, unit, hint, decimal, unread }: TextFieldProps) {
  const id = useId()
  const hintId = `${id}-hint`
  const errorId = `${id}-error`
  const unreadId = `${id}-unread`
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-semibold text-soft">{label}</label>
      <div className="relative">
        <input
          id={id}
          name={name}
          inputMode={decimal ? 'decimal' : undefined}
          autoComplete="off"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={error !== undefined}
          aria-describedby={[unread && unreadId, hint && hintId, error && errorId].filter(Boolean).join(' ') || undefined}
          className={inputClass}
          // what is typed does not go under the unit
          style={unit ? { paddingRight: '3.5rem' } : undefined}
        />
        {unit && <span aria-hidden="true" className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-muted">{unit}</span>}
      </div>
      {unread && <p id={unreadId} className="m-0 text-sm text-warn">No se leyó</p>}
      {error && <p id={errorId} role="alert" className="m-0 text-sm text-warn">{error}</p>}
      {hint && <p id={hintId} className="m-0 text-sm text-muted">{hint}</p>}
    </div>
  )
}
