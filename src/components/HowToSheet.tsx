import { useEffect, useRef, useState } from 'react'
import type { ExerciseNames } from '../domain/aliases'
import { findFigure } from '../domain/figures/find'
import { frameAt, stillFrame } from '../domain/figures/timeline'
import type { Figure } from '../domain/figures/types'
import { FigureDrawing } from './FigureDrawing'
import { primaryButton, Sheet } from './Sheet'

type Props = {
  /** Nombre con el que se está haciendo hoy: un ejercicio cambiado muestra el dibujo de la alternativa. */
  name: string
  /** Nota del ejercicio en la rutina. */
  note?: string
  /** Si hoy se cambió por una alternativa, el ejercicio de la rutina al que pertenece la nota. */
  noteFor?: string
  /** Para heredar el dibujo de un nombre anterior. */
  names?: ExerciseNames
  onClose: () => void
}

const prefersReducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

/** El croquis en bucle. Con movimiento reducido arranca quieto en la pose final; no avanza con la página oculta. */
function Animation({ figure }: { figure: Figure }) {
  const animated = figure.poses.length > 1
  const [playing, setPlaying] = useState(() => animated && !prefersReducedMotion())
  /** `null` mientras no se haya reproducido nunca. */
  const [seconds, setSeconds] = useState<number | null>(() => (playing ? 0 : null))
  const elapsed = useRef(0)

  useEffect(() => {
    if (!playing) return
    let request = 0
    let last: number | undefined
    const tick = (now: number) => {
      if (last !== undefined) elapsed.current += (now - last) / 1000
      last = now
      setSeconds(elapsed.current)
      request = requestAnimationFrame(tick)
    }
    const sync = () => {
      cancelAnimationFrame(request)
      last = undefined
      if (!document.hidden) request = requestAnimationFrame(tick)
    }
    sync()
    document.addEventListener('visibilitychange', sync)
    return () => {
      cancelAnimationFrame(request)
      document.removeEventListener('visibilitychange', sync)
    }
  }, [playing])

  const frame = seconds === null ? stillFrame(figure, figure.still) : frameAt(figure, seconds)

  return (
    <>
      <FigureDrawing figure={figure} frame={frame} />
      <div className="flex min-h-11 flex-none items-center justify-between gap-3">
        <p className="m-0 font-display text-[21px] font-bold leading-[1.15]">{frame.text}</p>
        {animated && (
          <button
            type="button"
            onClick={() => {
              setSeconds((s) => s ?? 0)
              setPlaying((p) => !p)
            }}
            className="flex h-11 flex-none items-center rounded-[10px] border border-line px-4 text-sm font-semibold"
          >
            {playing ? 'Pausar' : 'Ver movimiento'}
          </button>
        )}
      </div>
    </>
  )
}

/** Hoja "Cómo se hace": croquis animado, cuidados y la nota de la rutina. */
export default function HowToSheet({ name, note, noteFor, names, onClose }: Props) {
  const figure = findFigure(name, names)

  return (
    <Sheet
      label="Cómo se hace"
      title={name}
      footer={<button type="button" onClick={onClose} className={primaryButton}>Cerrar</button>}
      onClose={onClose}
    >
      {figure ? (
        <>
          <Animation key={figure.name} figure={figure} />
          <h3 className="m-0 mt-2 font-display text-[15px] font-semibold uppercase tracking-[0.09em] text-muted">Cuidados</h3>
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {figure.cues.map((cue) => (
              <li key={cue} className="flex items-start gap-2.5 text-[15px] text-soft">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="mt-0.5 flex-none text-power"><path d="M12 4l9 16H3z" /><path d="M12 10v4M12 17h.01" /></svg>
                {cue}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="m-0 text-[15px] text-soft">Todavía no hay dibujo de este ejercicio.</p>
      )}
      {note && (
        <div className="mt-2 flex flex-col gap-1 rounded-[10px] bg-surface2 px-3 py-2.5">
          <h3 className="m-0 text-[13px] font-semibold text-muted">{noteFor ? `Nota de tu rutina para ${noteFor}` : 'Nota de tu rutina'}</h3>
          <p className="m-0 text-sm text-soft">{note}</p>
        </div>
      )}
    </Sheet>
  )
}
