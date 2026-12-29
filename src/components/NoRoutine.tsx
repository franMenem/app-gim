import { Fragment, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useFirstSync } from '../data/hooks'
import { FETCHING_TEXT } from './cloudTexts'
import { NotFetchedNotice } from './NotFetchedNotice'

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
        {/* con `key`: lo de abajo no se vuelve a montar cuando cambia lo de arriba */}
        <Fragment key="bottom">{bottom}</Fragment>
      </main>
    )
  }

  return (
    <main className="mx-auto flex max-w-[480px] flex-col gap-4 px-4 pb-24 pt-6">
      {top}
      <h1 className="m-0 font-display text-3xl font-bold leading-[1.05]">Todavía no tenés una rutina</h1>
      {notice}
      <p className="m-0 text-muted">Importá un archivo CSV con tus ejercicios y la app te guía serie por serie.</p>
      {firstSync === 'failed' && <NotFetchedNotice />}
      <Link to="/rutinas/agregar" className="flex h-14 items-center justify-center rounded-xl bg-accent text-lg font-bold text-onaccent">
        Agregar una rutina
      </Link>
      <Fragment key="bottom">{bottom}</Fragment>
    </main>
  )
}
