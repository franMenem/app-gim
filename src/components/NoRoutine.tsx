import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useFirstSync } from '../data/hooks'
import { FETCHING_TEXT, NOT_FETCHED_TEXT } from './cloudTexts'

/**
 * Pantalla vacía cuando todavía no hay una rutina activa (Inicio y Rutina completa). `top` va arriba de todo, `notice`
 * debajo del título y `bottom` al final.
 */
export function NoRoutine({ top, notice, bottom }: { top?: ReactNode; notice?: ReactNode; bottom?: ReactNode }) {
  const firstSync = useFirstSync()

  if (firstSync === undefined || firstSync === 'waiting') {
    return (
      <main className="mx-auto flex max-w-[480px] flex-col gap-4 px-4 pb-24 pt-6">
        {top}
        <p aria-busy="true" className="m-0 text-muted">{firstSync ? FETCHING_TEXT : 'Cargando…'}</p>
        {notice}
        {bottom}
      </main>
    )
  }

  return (
    <main className="mx-auto flex max-w-[480px] flex-col gap-4 px-4 pb-24 pt-6">
      {top}
      <h1 className="m-0 font-display text-3xl font-bold leading-[1.05]">Todavía no tenés una rutina</h1>
      {notice}
      <p className="m-0 text-muted">Importá un archivo CSV con tus ejercicios y la app te guía serie por serie.</p>
      {firstSync === 'failed' && (
        <section className="flex flex-col rounded-2xl bg-powerbg px-3.5 pb-1 pt-3.5">
          <p className="m-0 text-[15px] font-semibold text-power">{NOT_FETCHED_TEXT}</p>
          <Link to="/cuenta" className="flex min-h-11 items-center text-sm font-semibold text-accent underline">Ver Cuenta</Link>
        </section>
      )}
      <Link to="/rutinas/agregar" className="flex h-14 items-center justify-center rounded-xl bg-accent text-lg font-bold text-onaccent">
        Agregar una rutina
      </Link>
      {bottom}
    </main>
  )
}
