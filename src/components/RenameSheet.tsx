import { useRef } from 'react'
import type { NameStats, RenamePlace, RenameQuestion } from '../data/repositories'
import { formatWeight } from '../domain/text'
import { plural } from '../lib/format'
import { DOUBLE_TAP_MS } from '../lib/touch'
import { cancelButton, primaryButton, Sheet } from './Sheet'

type Props = {
  question: RenameQuestion
  /** La rutina del ejercicio que se está editando: sus días se nombran, las otras se cuentan. */
  routineId: string
  /** `same`: es el mismo ejercicio (o, con un nombre reservado, juntarlos). */
  onAnswer: (same: boolean) => void
  onClose: () => void
}

const secondary = 'flex min-h-14 flex-none flex-col items-center justify-center rounded-xl border border-line px-3 py-2 text-center text-[17px] font-bold leading-tight disabled:opacity-40'
const hint = 'text-sm font-normal'
const line = 'm-0 text-[15px] text-soft'

const list = (parts: string[]) => (parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} y ${parts[parts.length - 1]}`)

/** "80 kg"; contando el cuerpo, "0 kg de lastre (80 kg en total)". */
const rmText = (kg: number, totalKg?: number) =>
  totalKg === undefined ? `${formatWeight(kg)} kg` : `${formatWeight(kg)} kg de lastre (${formatWeight(totalKg)} kg en total)`

/** "12 sesiones y un RM de 80 kg"; undefined si no hay nada anotado. */
function describeStats({ sessions, maxKg, totalKg }: NameStats): string | undefined {
  const parts = [
    ...(sessions > 0 ? [plural(sessions, 'sesión', 'sesiones')] : []),
    ...(maxKg !== undefined ? [`un RM de ${rmText(maxKg, totalKg)}`] : []),
  ]
  return parts.length ? list(parts) : undefined
}

function describePlaces(places: RenamePlace[], routineId: string, detailed: boolean): string | undefined {
  if (places.length < 2) return undefined
  if (!detailed) return `Se cambia en ${places.length} lugares.`
  const days = [...new Set(places.filter((p) => p.routineId === routineId).map((p) => p.day))]
  const others = new Set(places.filter((p) => p.routineId !== routineId).map((p) => p.routineId)).size
  const names = [...days, ...(others > 0 ? [plural(others, 'rutina más', 'rutinas más')] : [])]
  return `Se cambia en ${places.length} lugares: ${list(names)}.`
}

/** La pregunta antes de guardar un ejercicio con otro nombre. Ninguna opción viene elegida. */
export function RenameSheet({ question, routineId, onAnswer, onClose }: Props) {
  const { kind, from, to, current, old, next, joinedMaxKg, joinedTotalKg, mixedBody } = question
  const reserved = kind === 'reserved'
  const nextStats = describeStats(next)
  const taken = !reserved && nextStats !== undefined
  const oldStats = describeStats(old)
  const places = describePlaces(question.places, routineId, !reserved && !taken)
  // aparece donde estaba "Guardar cambios": el segundo toque de un toque doble no puede contestar
  const shownAt = useRef(Date.now())
  const answer = (same: boolean) => () => {
    if (Date.now() - shownAt.current >= DOUBLE_TAP_MS) onAnswer(same)
  }

  const title = reserved ? 'Ese nombre ya se usó' : taken ? `Ya tenés "${to}"` : 'Cambiaste el nombre'
  return (
    <Sheet
      label={title}
      title={title}
      longNames
      footer={
        <>
          <button type="button" onClick={answer(true)} className={`${primaryButton} flex-col`}>
            {reserved ? `Juntar con "${current}"` : taken ? 'Juntar los historiales' : (
              <>
                Sí, solo cambia el nombre
                <span className={hint}>Conserva historial, RM y dibujo.</span>
              </>
            )}
          </button>
          {!reserved && (
            <button type="button" onClick={answer(false)} className={secondary}>
              No, es otro ejercicio
              <span className={`${hint} text-muted`}>{taken ? `"${to}" sigue con su historial.` : `"${to}" arranca de cero.`}</span>
            </button>
          )}
          <button type="button" onClick={onClose} className={cancelButton}>Cancelar</button>
        </>
      }
      onClose={onClose}
    >
      {reserved ? (
        <p className={line}>{`"${to}" es como se llamaba antes "${current}". Podés juntarlos y queda "${current}", o cancelar y elegir otro nombre.`}</p>
      ) : taken ? (
        <>
          <p className={line}>{`Tiene ${nextStats}.`}</p>
          <p className={line}>{oldStats ? `"${from}" tiene ${oldStats}.` : `"${from}" no tiene nada anotado en este teléfono.`}</p>
        </>
      ) : (
        <>
          <p className={line}>{`"${from}" ahora es "${to}".`}</p>
          <p className="m-0 text-[17px] font-bold">¿Es el mismo ejercicio?</p>
          {oldStats && <p className={line}>{`Tiene ${oldStats}.`}</p>}
        </>
      )}
      {places && <p className={line}>{places}</p>}
      {mixedBody && (reserved || taken) && (
        <p className="m-0 text-[15px] font-semibold text-warn">Uno cuenta tu peso corporal y el otro no: juntos lo cuentan y los kilos pueden cambiar, también subir. Revisalos antes de entrenar.</p>
      )}
      {taken && (
        <p className={line}>
          {['Si los juntás se ven como uno solo.', ...(joinedMaxKg !== undefined ? [`Vale el RM cargado más nuevo: ${rmText(joinedMaxKg, joinedTotalKg)}.`] : []), 'Podés separarlos después.'].join(' ')}
        </p>
      )}
    </Sheet>
  )
}
