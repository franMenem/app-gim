import { useRef, useState, type FormEvent } from 'react'
import { useRepos } from '../data/ReposProvider'
import type { InjuryResult } from '../data/repositories'
import type { InjuryEntry } from '../domain/pains'
import { plural } from '../lib/format'
import { DOUBLE_TAP_MS } from '../lib/touch'
import { Sheet, cancelButton, primaryButton } from './Sheet'

const MESSAGES = {
  taken: 'Ya tenés una lesión activa con ese nombre.',
  invalid: 'Escribí un nombre de hasta 40 letras.',
  failed: 'No se pudo guardar. Probá de nuevo.',
}
const action = 'min-h-12 flex-none rounded-xl border border-line px-3 font-semibold'

/** Add an injury or, with `injury`, rename it, stop asking about it or delete it. */
export function InjurySheet({ injury, onClose }: { injury?: InjuryEntry; onClose(): void }) {
  const { profile } = useRepos()
  const [name, setName] = useState(injury?.name ?? '')
  const [problem, setProblem] = useState<keyof typeof MESSAGES>()
  /** How many answers are going to be deleted; with a number, it is being confirmed. */
  const [answers, setAnswers] = useState<number>()
  // the confirmation appears under the finger: the second tap of a double tap cannot delete
  const askedAt = useRef(0)
  const busy = useRef(false)

  async function run(operation: () => Promise<InjuryResult | void>) {
    if (busy.current) return
    busy.current = true
    setProblem(undefined)
    try {
      const result = await operation()
      if (result && result !== 'saved') setProblem(result)
      else onClose()
    } catch {
      setProblem('failed')
    } finally {
      busy.current = false
    }
  }

  const save = (event: FormEvent) => {
    event.preventDefault()
    void run(() => (injury ? profile.renameInjury(injury.id, name) : profile.addInjury(name)))
  }

  async function askToRemove() {
    try {
      setAnswers(await profile.answersOf(injury!.id))
      askedAt.current = Date.now()
    } catch {
      setProblem('failed')
    }
  }

  const title = injury ? injury.name : 'Agregar lesión'
  return (
    <Sheet label={title} title={title} onClose={onClose} footer={<button type="button" onClick={onClose} className={cancelButton}>Cancelar</button>}>
      <form onSubmit={save} className="flex flex-col gap-2">
        <label className="flex flex-col gap-1.5 text-sm font-semibold text-muted">
          Nombre
          <input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} className="h-14 rounded-xl border border-line bg-ground px-3 text-base font-semibold text-fg" />
        </label>
        <button type="submit" className={primaryButton}>Guardar</button>
      </form>
      {problem && <p role="alert" className="m-0 text-sm font-semibold text-warn">{MESSAGES[problem]}</p>}
      {injury && (
        <>
          <p className="m-0 text-sm text-muted">Si es otra lesión, agregá una nueva: así no se mezclan las respuestas.</p>
          <button type="button" onClick={() => void run(() => profile.setInjuryActive(injury.id, !injury.isActive))} className={action}>
            {injury.isActive ? 'Dejar de preguntar' : 'Volver a preguntar'}
          </button>
          {answers === undefined ? (
            <button type="button" onClick={() => void askToRemove()} className={`${action} text-warn`}>Borrar con sus respuestas</button>
          ) : (
            <div role="group" aria-label="Confirmar el borrado" className="flex flex-col gap-2 rounded-xl bg-surface2 p-3.5">
              <p className="m-0 text-sm font-semibold">{answers === 0 ? 'Se borra el nombre. No se puede deshacer.' : `Se borran el nombre y ${plural(answers, 'respuesta', 'respuestas')}. No se puede deshacer.`}</p>
              <button
                type="button"
                onClick={() => { if (Date.now() - askedAt.current >= DOUBLE_TAP_MS) void run(() => profile.removeInjury(injury.id)) }}
                className={`${action} text-warn`}
              >
                Sí, borrar
              </button>
            </div>
          )}
        </>
      )}
    </Sheet>
  )
}
