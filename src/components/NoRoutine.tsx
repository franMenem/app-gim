import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'

/** Pantalla vacía cuando todavía no hay una rutina activa (Inicio y Rutina completa). */
export function NoRoutine({ top }: { top?: ReactNode }) {
  return (
    <main className="mx-auto flex max-w-[480px] flex-col gap-4 px-4 pb-24 pt-6">
      {top}
      <h1 className="m-0 font-display text-3xl font-bold leading-[1.05]">Todavía no tenés una rutina</h1>
      <p className="m-0 text-muted">Importá un archivo CSV con tus ejercicios y la app te guía serie por serie.</p>
      <Link to="/rutinas" className="flex h-14 items-center justify-center rounded-xl bg-accent text-lg font-bold text-onaccent">
        Importar una rutina
      </Link>
    </main>
  )
}
