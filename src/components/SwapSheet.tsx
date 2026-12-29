import { useState } from 'react'
import { NO_NAMES, type ExerciseNames } from '../domain/aliases'
import type { RoutineItem } from '../domain/types'
import { cancelButton, primaryButton, Sheet } from './Sheet'

type Props = {
  item: RoutineItem
  /** Nombre con el que se está haciendo hoy (el original o una alternativa). */
  currentName: string
  /** `name` es una alternativa del ejercicio o su nombre original (para volver atrás). */
  onChoose: (name: string) => void
  onClose: () => void
  /** Para comparar por ejercicio y no por cómo está escrito. */
  names?: ExerciseNames
}

const radio = (selected: boolean) => (
  <span className={`flex h-[22px] w-[22px] flex-none items-center justify-center rounded-full border-2 ${selected ? 'border-accent' : 'border-line2'}`}>
    {selected && <span className="h-2.5 w-2.5 rounded-full bg-accent" />}
  </span>
)

/** Hoja "Cambiar ejercicio": elegir una alternativa para hoy o volver al ejercicio de la rutina. */
export function SwapSheet({ item, currentName, onChoose, onClose, names = NO_NAMES }: Props) {
  const same = (a: string, b: string) => names.keyOf(a) === names.keyOf(b)
  const [selected, setSelected] = useState(currentName)
  const swapped = !same(currentName, item.name)
  const originalLabel = swapped ? `Volver a ${item.name}` : `Mantener ${item.name}`
  const unchanged = same(selected, currentName)
  const original = same(selected, item.name)

  const label = unchanged
    ? `Mantener ${currentName}`
    : original ? `Volver a ${item.name}` : `Cambiar por ${selected}`

  if (item.alternatives.length === 0) {
    return (
      <Sheet
        label="Cambiar ejercicio"
        title={`Cambiar ${currentName}`}
        footer={<button type="button" onClick={onClose} className={primaryButton}>Cerrar</button>}
        onClose={onClose}
      >
        <p className="m-0 text-[15px] text-soft">Este ejercicio no tiene alternativas. Podés agregarlas en el editor.</p>
      </Sheet>
    )
  }

  return (
    <Sheet
      label="Cambiar ejercicio"
      title={`Cambiar ${currentName}`}
      description="Vale solo para hoy. Las series quedan guardadas en el historial del ejercicio que elijas."
      footer={
        <>
          <button type="button" onClick={() => (unchanged ? onClose() : onChoose(selected))} className={primaryButton}>{label}</button>
          <button type="button" onClick={onClose} className={cancelButton}>Cancelar</button>
        </>
      }
      onClose={onClose}
    >
      {item.alternatives.map((alt) => {
        const on = same(selected, alt.name)
        return (
          <button
            key={alt.name}
            type="button"
            aria-pressed={on}
            onClick={() => setSelected(alt.name)}
            className={`flex min-h-[72px] flex-none items-center gap-3 rounded-[14px] px-3.5 py-3 text-left ${on ? 'border-2 border-accent bg-ground' : 'border border-line'}`}
          >
            {radio(on)}
            <span className="flex flex-1 flex-col gap-0.5">
              <span className="text-[17px] font-bold">{alt.name}</span>
              {alt.note && <span className={`text-sm ${on ? 'text-soft' : 'text-muted'}`}>{alt.note}</span>}
            </span>
          </button>
        )
      })}
      <button
        type="button"
        aria-pressed={original}
        onClick={() => setSelected(item.name)}
        className={`flex min-h-14 flex-none items-center gap-3 rounded-[14px] px-3.5 py-3 text-left ${original ? 'border-2 border-accent bg-ground' : 'border border-line'}`}
      >
        {radio(original)}
        <span className="flex-1 text-base font-semibold text-soft">{originalLabel}</span>
      </button>
    </Sheet>
  )
}
