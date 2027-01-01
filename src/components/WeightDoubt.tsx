import { formatWeight } from '../domain/text'
import type { BodyWeight } from '../domain/types'
import { formatDayMonth } from '../lib/format'

/** A weight that differs a lot from the closest one in date: both are shown and it can be saved anyway. */
export function WeightDoubt({ near, kg, onConfirm }: { near: BodyWeight; kg: number; onConfirm(): void }) {
  return (
    <div role="group" aria-label="Confirmar el peso" className="flex flex-col gap-2 rounded-xl bg-warnbg p-3.5">
      {/* noon of that day, so that the time zone does not shift it to the previous one */}
      <p className="m-0 text-sm font-semibold text-warn">
        {`El ${formatDayMonth(`${near.day}T12:00:00`)} anotaste ${formatWeight(near.kg)} kg y ahora ponés ${formatWeight(kg)} kg. ¿Está bien?`}
      </p>
      <button type="button" onClick={onConfirm} className="h-12 rounded-xl border border-line font-semibold">Sí, está bien</button>
    </div>
  )
}
