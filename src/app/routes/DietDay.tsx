import { useRef } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { BackLink } from '../../components/BackLink'
import { Confirm, DietEditor } from '../../components/food/DietEditor'
import { DietPending } from '../../components/food/DietPending'
import { FoodPage } from '../../components/food/FoodPage'
import { dietButton } from '../../components/food/WriteBox'
import { NotFetchedNotice } from '../../components/NotFetchedNotice'
import { ScreenHeader } from '../../components/ScreenHeader'
import { useDietDay, useDietSync } from '../../data/dietHooks'
import { useRepos } from '../../data/ReposProvider'
import { DIET_GONE, NAME_MAX } from '../../domain/food/diet'
import { WEEKDAYS } from '../../domain/food/weekdays'
import type { DietDay as Day } from '../../domain/types'
import { DIET_PATH, dietDayPath, stepsBack } from '../foodPaths'
import { useDietAction } from '../useDietAction'
import { useDraft } from '../useDraft'

/** Un tipo de día, cuando hay más de uno (o al agregar el segundo). */
export function DietDay() {
  const { id = '' } = useParams()
  const { state } = useLocation()
  const day = useDietDay(id)
  const sync = useDietSync()
  const pop = stepsBack(state) > 0
  const header = (title: string) => <ScreenHeader title={title} back={DIET_PATH} backLabel="Volver a tu dieta" pop={pop} />

  if (day === undefined || !sync || sync === 'waiting') {
    return <FoodPage>{header('Tu dieta')}<DietPending loading={day === undefined || !sync} /></FoodPage>
  }
  if (!day) {
    return (
      <FoodPage>
        {header('Tu dieta')}
        <p className="m-0 text-muted">{DIET_GONE}</p>
        <BackLink to={DIET_PATH} pop={pop} className="flex h-12 items-center justify-center font-semibold text-accent">Ir a tu dieta</BackLink>
      </FoodPage>
    )
  }
  return (
    <FoodPage>
      {header(day.name)}
      {sync === 'failed' && <NotFetchedNotice />}
      <Settings key={day.id} day={day} />
      <DietEditor key={`comidas-${day.id}`} day={day} />
      <Actions day={day} />
    </FoodPage>
  )
}

function Settings({ day }: { day: Day }) {
  const { diet } = useRepos()
  const { failure, run } = useDietAction()
  const name = useDraft(day.name, async (text) => {
    // sin nombre no se guarda: queda el que había
    if (text.trim() && !(await run(() => diet.setName(day.id, text.trim())))) throw new Error('sin guardar')
  })
  return (
    <div className="flex flex-col gap-2.5">
      <label className="flex flex-col gap-1 text-sm font-semibold text-soft">
        Nombre de la dieta
        <input
          value={name.value}
          maxLength={NAME_MAX}
          autoComplete="off"
          onChange={(e) => name.change(e.target.value)}
          onBlur={name.commit}
          className="box-border h-11 w-full rounded-xl border border-line bg-surface px-3.5 text-[17px] text-fg focus:border-accent"
        />
      </label>
      <div role="group" aria-label="Días" className="flex gap-1.5">
        {WEEKDAYS.map((label, index) => {
          const marked = day.weekdays.includes(index + 1)
          return (
            <button
              key={label}
              type="button"
              aria-label={label}
              aria-pressed={marked}
              onClick={() => void run(() => diet.toggleWeekday(day.id, index + 1))}
              className={`h-11 min-w-0 flex-1 rounded-lg border font-semibold ${marked ? 'border-accent bg-accent text-onaccent' : 'border-line bg-surface text-fg'}`}
            >
              {label === 'miércoles' ? 'X' : label[0].toUpperCase()}
            </button>
          )
        })}
      </div>
      {failure && <p role="alert" className="m-0 text-sm font-semibold text-warn">{failure}</p>}
    </div>
  )
}

function Actions({ day }: { day: Day }) {
  const { diet } = useRepos()
  const navigate = useNavigate()
  const { state } = useLocation()
  const { failure, run } = useDietAction()
  const busy = useRef(false)
  const pasos = stepsBack(state)
  return (
    <>
      <button
        type="button"
        onClick={() => {
          if (busy.current) return
          busy.current = true
          void run(async () => {
            const id = await diet.create(day.id)
            // reemplaza: "atrás" sigue yendo a la lista
            navigate(dietDayPath(id), { replace: true, state: { pasos } })
          }).then(() => { busy.current = false })
        }}
        className={`${dietButton} flex-none`}
      >
        Copiar
      </button>
      <Confirm
        label="Borrar la dieta"
        confirm="Tocá otra vez para borrar"
        onConfirm={() => void run(async () => {
          await diet.remove(day.id)
          if (pasos > 0) navigate(-1)
          else navigate(DIET_PATH, { replace: true })
        })}
      />
      {failure && <p role="alert" className="m-0 text-sm font-semibold text-warn">{failure}</p>}
    </>
  )
}
