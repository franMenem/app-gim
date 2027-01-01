import { useRef, useState } from 'react'
import { useRepos } from '../data/ReposProvider'
import { rmOf, type BodyState } from '../domain/bodyweight'
import { formatWeight } from '../domain/text'
import type { ExerciseMax } from '../domain/types'
import { formatShortDate } from '../lib/format'

const DELETE_FAILED = 'No se pudo borrar el RM. Probá de nuevo.'

/** The entered 1RMs of an exercise, the current one first. Deleting asks for a second tap on the same row. */
export function MaxList({ maxes, marked, body }: { maxes: ExerciseMax[]; marked?: boolean; body?: BodyState }) {
  const repos = useRepos()
  const [asking, setAsking] = useState<string>()
  const [error, setError] = useState<string>()
  // on cancelling, the focus goes back to that row's trash button, which is mounted again
  const returnTo = useRef<string>()

  async function remove(id: string) {
    setAsking(undefined)
    setError(undefined)
    try {
      await repos.maxes.remove(id)
    } catch {
      setError(DELETE_FAILED)
    }
  }

  /** In a bodyweight exercise it also says at what body weight it was entered, or that it is added weight only. */
  const kilos = (max: ExerciseMax) => {
    const own = `${formatWeight(max.weightKg)} kg`
    if (!marked) return own
    if (!max.countsBody) return `${own} · solo lastre`
    const total = rmOf(max, body).totalKg
    return total === undefined || typeof body !== 'object' ? own : `${own} · con ${formatWeight(body.kgAt(max.setAt))} kg ese día · ${formatWeight(total)} en total`
  }

  return (
    <>
      {error && <p role="alert" className="m-0 rounded-xl bg-warnbg px-3.5 py-3 text-[15px] font-semibold text-warn">{error}</p>}
      <ul aria-label="Tus RM" className="m-0 flex list-none flex-col rounded-[14px] border border-line bg-surface p-0 text-[15px]">
        {maxes.map((max, i) => (
          <li key={max.id} className={`flex min-h-14 items-center gap-2 py-1.5 pl-3.5 pr-1.5 ${i > 0 ? 'border-t border-line' : ''}`}>
            {asking === max.id ? (
              <>
                <span id={`delete-rm-${max.id}`} className="flex-1 font-semibold">¿Borrar este RM?</span>
                <button type="button" autoFocus aria-describedby={`delete-rm-${max.id}`} onClick={() => void remove(max.id)} className="h-11 rounded-[10px] border border-line px-3 text-sm font-semibold text-warn">Borrar</button>
                <button type="button" onClick={() => { returnTo.current = max.id; setAsking(undefined) }} className="h-11 rounded-[10px] border border-line px-3 text-sm font-semibold">Cancelar</button>
              </>
            ) : (
              <>
                <span className="flex-1 text-soft">{`${formatShortDate(max.setAt)} · ${max.source === 'estimated' ? 'estimado' : 'a mano'}`}</span>
                <span className={`font-semibold tabular-nums ${marked ? 'max-w-[55%] text-right' : ''}`}>{kilos(max)}</span>
                <button
                  ref={(el) => {
                    if (!el || returnTo.current !== max.id) return
                    returnTo.current = undefined
                    el.focus()
                  }}
                  type="button"
                  aria-label={`Borrar RM de ${formatWeight(max.weightKg)} kg del ${formatShortDate(max.setAt)}`}
                  onClick={() => setAsking(max.id)}
                  className="flex h-11 w-11 flex-none items-center justify-center rounded-[10px] text-muted"
                >
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5" /></svg>
                </button>
              </>
            )}
          </li>
        ))}
      </ul>
    </>
  )
}
