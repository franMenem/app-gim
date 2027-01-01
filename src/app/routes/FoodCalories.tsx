import { useId, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { CaloriesChart } from '../../components/food/CaloriesChart'
import { FoodPage } from '../../components/food/FoodPage'
import { Segmented } from '../../components/food/Segmented'
import { ScreenHeader } from '../../components/ScreenHeader'
import { useEntriesBetween, useGoals, useMarksBetween } from '../../data/foodHooks'
import { useToday } from '../../data/hooks'
import { formatInt } from '../../domain/food/numbers'
import { trend, trendStart, weekAverage, type TrendRange } from '../../domain/food/trend'
import type { FoodEntry, FoodMark } from '../../domain/types'
import { stepsBack } from '../foodPaths'

const card = 'rounded-2xl border border-line bg-surface'

export function FoodCalories() {
  const today = useToday()
  const { state } = useLocation()
  const [range, setRange] = useState<TrendRange>('days')
  // at midnight it is read again: meanwhile, the previous entries stay and the chart is not unmounted
  const read = useRef<FoodEntry[]>()
  read.current = useEntriesBetween(trendStart(today), today) ?? read.current
  const entries = read.current
  const readMarks = useRef<FoodMark[]>()
  readMarks.current = useMarksBetween(trendStart(today), today) ?? readMarks.current
  const marks = readMarks.current
  const goals = useGoals()

  return (
    <FoodPage>
      <ScreenHeader title="Tus calorías" back="/comida" backLabel="Volver a Comida" pop={stepsBack(state) > 0} />
      <Segmented<TrendRange>
        label="Período"
        value={range}
        options={[['days', '2 semanas'], ['weeks', '3 meses']]}
        onChange={setRange}
      />
      {!entries || !marks || !goals ? (
        <p aria-busy="true" className="m-0 text-muted">Cargando…</p>
      ) : (
        <Calories range={range} {...trend(range, entries, goals, today, marks)} average={weekAverage(entries, today, marks)} />
      )}
      <p className="m-0 text-sm text-muted">
        Valores de USDA FoodData Central. Los de productos escaneados, de{' '}
        <a href="https://world.openfoodfacts.org" target="_blank" rel="noreferrer" className="text-accent underline">Open Food Facts</a>.
      </p>
    </FoodPage>
  )
}

type Props = ReturnType<typeof trend> & { range: TrendRange; average: ReturnType<typeof weekAverage> }

function Calories({ range, bars, reference, emptyText, incomplete, average }: Props) {
  const captionId = useId()

  return (
    <>
      {emptyText ? (
        <p className={`${card} m-0 p-4 text-muted`}>{emptyText}</p>
      ) : (
        <figure className={`${card} m-0 flex flex-col gap-2 p-3.5`}>
          <figcaption id={captionId} className="font-semibold">{range === 'days' ? 'Calorías por día' : 'Promedio por día, semana a semana'}</figcaption>
          {/* `key`: on changing period nothing stays selected */}
          <CaloriesChart key={range} bars={bars} range={range} labelledBy={captionId} />
          {reference && (
            <p className="m-0 flex items-center gap-2 text-sm text-soft">
              <span aria-hidden="true" className="w-5 border-t-2 border-dashed border-power" />
              {reference}
            </p>
          )}
        </figure>
      )}

      <div className={`${card} p-3.5`}>
        {average.kcal === undefined ? (
          <p className="m-0 text-muted">{average.text}</p>
        ) : (
          <>
            <p className="m-0">
              <strong className="block font-display text-[34px] leading-[1.05]">{formatInt(average.kcal)}</strong>
              <span className="text-muted">kcal de promedio en los últimos 7 días</span>
            </p>
            <p className="m-0 mt-2 font-semibold">{average.text}</p>
          </>
        )}
      </div>
      <p className="m-0 text-sm text-muted">{`Los días sin anotar${incomplete ? ' o con algo sin calorías' : ''} no cuentan en el promedio. Hoy tampoco, hasta que termine.`}</p>
    </>
  )
}
