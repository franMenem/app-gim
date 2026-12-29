import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { BackLink } from '../../components/BackLink'
import { FoodPage } from '../../components/food/FoodPage'
import { Segmented } from '../../components/food/Segmented'
import { ScreenHeader } from '../../components/ScreenHeader'
import { primaryButton } from '../../components/Sheet'
import { useCustomFoods } from '../../data/foodHooks'
import { useRepos } from '../../data/ReposProvider'
import { customDraft, validateCustomFood, type CustomDraft, type CustomFoodData } from '../../domain/food/customFood'
import type { Meal } from '../../domain/food/totals'
import type { CustomFood } from '../../domain/types'
import { useToday } from '../foodDay'
import { addPath, amountPath, readDayMeal, stepsBack } from '../foodPaths'

const FAILED = 'No se pudo guardar. Probá de nuevo.'
const GONE = 'Ese alimento ya no está.'

export function FoodCustom() {
  const today = useToday()
  const [params] = useSearchParams()
  const { id } = useParams()
  const { state } = useLocation()
  const customs = useCustomFoods()
  // se queda con lo primero que leyó: lo que cambie o se borre debajo no pisa lo escrito
  const opened = useRef<CustomFood>()

  const target = readDayMeal(params, today)
  if (!target) return <Navigate to="/comida" replace />
  const { day, meal } = target
  const pop = stepsBack(state) > 0

  if (id === undefined) {
    return (
      <FoodPage>
        <ScreenHeader title="Alimento nuevo" back={addPath(day, meal)} backLabel="Volver a la búsqueda" pop={pop} />
        <CustomForm day={day} meal={meal} />
      </FoodPage>
    )
  }

  opened.current ??= customs?.find((food) => food.id === id)
  return (
    <FoodPage>
      <ScreenHeader title="Editar alimento" back={amountPath(day, meal, id)} backLabel="Volver a la cantidad" pop={pop} />
      {opened.current ? (
        <CustomForm day={day} meal={meal} food={opened.current} />
      ) : !customs ? (
        <p aria-busy="true" className="m-0 text-muted">Cargando…</p>
      ) : (
        <>
          <p className="m-0 text-muted">{GONE}</p>
          <BackLink to={addPath(day, meal)} pop={false} className="flex h-12 items-center justify-center font-semibold text-accent">
            Buscar otro
          </BackLink>
        </>
      )}
    </FoodPage>
  )
}

type Field = 'name' | 'portion' | 'kcal' | 'protein'

/** El formulario de la etiqueta. Sin `food`, es uno nuevo. */
function CustomForm({ day, meal, food }: { day: string; meal: Meal; food?: CustomFood }) {
  const repo = useRepos().food
  const navigate = useNavigate()
  const { state } = useLocation()
  const [draft, setDraft] = useState<CustomDraft>(() => (food
    ? customDraft(food)
    // arranca por porción: si no se mira el selector, pide el tamaño en vez de tomar los números por cada 100
    : { name: (state as { nombre?: string } | null)?.nombre ?? '', basis: 'portion', portion: '', kcal: '', protein: '', measure: 'g' }))
  const [error, setError] = useState<{ field: Field; error: string }>()
  const [failure, setFailure] = useState<string>()
  const [confirming, setConfirming] = useState(false)
  const busy = useRef(false)
  // guardar tarda: si mientras tanto se salió, no se navega
  const shown = useRef(true)
  useEffect(() => {
    shown.current = true
    return () => {
      shown.current = false
    }
  }, [])

  const change = (more: Partial<CustomDraft>) => {
    setDraft({ ...draft, ...more })
    setError(undefined)
    setConfirming(false)
  }

  /** `action` devuelve a dónde salir. */
  async function run(action: () => Promise<() => void>) {
    if (busy.current) return
    busy.current = true
    setFailure(undefined)
    try {
      const leave = await action()
      if (shown.current) leave()
    } catch {
      busy.current = false
      // borrado en otro dispositivo: probar de nuevo no sirve
      const gone = food && (await repo.customFood(food.id).then((found) => !found, () => false))
      setFailure(gone ? GONE : FAILED)
    }
  }

  async function save(data: CustomFoodData) {
    const { id } = await repo.saveCustomFood(data, food?.id)
    const pasos = stepsBack(state)
    // en los dos casos "atrás" no vuelve al formulario
    return food && pasos > 0
      ? () => navigate(-1)
      : () => navigate(amountPath(day, meal, id), { replace: true, state: { pasos } })
  }

  async function remove(id: string) {
    await repo.removeCustomFood(id)
    // debajo están la cantidad del que se borró y la búsqueda
    return stepsBack(state) > 1 ? () => navigate(-2) : () => navigate(addPath(day, meal), { replace: true })
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const result = validateCustomFood(draft)
    if (result.ok) return void run(() => save(result.food))
    setError(result)
    ;(event.currentTarget.elements.namedItem(result.field) as HTMLInputElement).focus()
  }

  const per = draft.basis === 'portion' ? 'por porción' : `cada 100 ${draft.measure}`
  const field = (name: Field) => ({
    name,
    value: draft[name],
    onChange: (value: string) => change({ [name]: value }),
    error: error?.field === name ? error.error : undefined,
  })

  return (
    <form onSubmit={submit} noValidate className="flex flex-1 flex-col gap-4">
      <TextField label="Nombre" {...field('name')} />
      <Segmented
        label="Sólido o líquido"
        value={draft.measure}
        options={[['g', 'Sólido (g)'], ['ml', 'Líquido (ml)']]}
        onChange={(measure) => change({ measure })}
      />
      <div role="group" aria-labelledby="etiqueta-dice" className="flex flex-col gap-1.5">
        <span id="etiqueta-dice" className="text-sm font-semibold text-soft">La etiqueta dice los valores</span>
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

      <div className="mt-auto flex flex-col gap-2">
        {failure && <p role="alert" className="m-0 text-sm font-semibold text-warn">{failure}</p>}
        <button type="submit" className={primaryButton}>Guardar</button>
        {food && (
          <button
            type="button"
            onClick={() => (confirming ? void run(() => remove(food.id)) : setConfirming(true))}
            className="flex h-12 items-center justify-center font-semibold text-warn"
          >
            {confirming ? 'Tocá otra vez para borrar' : 'Borrar'}
          </button>
        )}
      </div>
    </form>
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
}

function TextField({ label, name, value, onChange, error, unit, hint, decimal }: TextFieldProps) {
  const id = useId()
  const hintId = `${id}-ayuda`
  const errorId = `${id}-error`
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
          aria-describedby={[hint && hintId, error && errorId].filter(Boolean).join(' ') || undefined}
          className={inputClass}
          // lo escrito no pasa por debajo de la medida
          style={unit ? { paddingRight: '3.5rem' } : undefined}
        />
        {unit && <span aria-hidden="true" className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-muted">{unit}</span>}
      </div>
      {error && <p id={errorId} role="alert" className="m-0 text-sm text-warn">{error}</p>}
      {hint && <p id={hintId} className="m-0 text-sm text-muted">{hint}</p>}
    </div>
  )
}
