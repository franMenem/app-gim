import { formatWeight } from '../domain/text'
import type { BodyWeight } from '../domain/types'
import { formatDayMonth } from '../lib/format'

/** Un peso que difiere mucho del más cercano en fecha: se muestran los dos y se puede guardar igual. */
export function WeightDoubt({ near, kg, onConfirm }: { near: BodyWeight; kg: number; onConfirm(): void }) {
  return (
    <div role="group" aria-label="Confirmar el peso" className="flex flex-col gap-2 rounded-xl bg-warnbg p-3.5">
      {/* el mediodía de ese día, para que el huso no lo corra al anterior */}
      <p className="m-0 text-sm font-semibold text-warn">
        {`El ${formatDayMonth(`${near.day}T12:00:00`)} anotaste ${formatWeight(near.kg)} kg y ahora ponés ${formatWeight(kg)} kg. ¿Está bien?`}
      </p>
      <button type="button" onClick={onConfirm} className="h-12 rounded-xl border border-line font-semibold">Sí, está bien</button>
    </div>
  )
}
