import { useState } from 'react'
import { useRepos } from '../data/ReposProvider'
import type { ExerciseAlias } from '../domain/types'

const sectionTitle = 'm-0 font-display text-[15px] font-semibold uppercase tracking-[0.09em] text-muted'

/** "Nombres anteriores" del historial, con "Separar" para volver a tener dos ejercicios. */
export function FormerNames({ names }: { names: ExerciseAlias[] }) {
  const { aliases } = useRepos()
  const [confirming, setConfirming] = useState<string>()
  const [failed, setFailed] = useState(false)

  async function separate(id: string) {
    setFailed(false)
    setConfirming(undefined)
    try {
      await aliases.separate(id)
    } catch {
      setFailed(true)
    }
  }

  return (
    <section aria-labelledby="nombres-anteriores" className="flex flex-col gap-2 [overflow-wrap:anywhere]">
      <h2 id="nombres-anteriores" className={sectionTitle}>Nombres anteriores</h2>
      <ul className="m-0 flex list-none flex-col divide-y divide-line rounded-[14px] border border-line bg-surface p-0">
        {names.map((alias) => (
          <li key={alias.id} className="flex flex-col gap-2 px-3.5 py-2">
            {confirming === alias.id ? (
              <>
                <p className="m-0 text-sm text-soft">{`¿Separar "${alias.fromName}"? Vuelve a tener su historial y su RM aparte. Los nombres en tus rutinas no cambian: corregilos en cada ejercicio.`}</p>
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" onClick={() => setConfirming(undefined)} className="h-11 rounded-xl border border-line font-semibold">Cancelar</button>
                  <button type="button" onClick={() => void separate(alias.id)} className="h-11 rounded-xl bg-accent font-bold text-onaccent">Separar</button>
                </div>
              </>
            ) : (
              <div className="flex items-center justify-between gap-3">
                <span className="min-w-0 break-words">{alias.fromName}</span>
                <button type="button" aria-label={`Separar ${alias.fromName}`} onClick={() => setConfirming(alias.id)} className="h-11 flex-none px-2 text-sm font-semibold text-accent">Separar</button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {failed && <p role="alert" className="m-0 text-sm font-semibold text-warn">No se pudo guardar. Probá de nuevo.</p>}
    </section>
  )
}
