import { FETCHING_TEXT } from '../cloudTexts'

/** Mientras puede estar bajando la dieta de la cuenta no se edita. */
export function DietPending({ loading }: { loading: boolean }) {
  return <p aria-busy="true" className="m-0 rounded-2xl border border-line bg-surface p-4 text-muted">{loading ? 'Cargando…' : FETCHING_TEXT}</p>
}
