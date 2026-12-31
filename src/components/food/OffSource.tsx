/** Where the values of an `off:` come from. People enter them: the user is asked to compare with the label. */
import type { ReactNode } from 'react'
import { formatInt } from '../../domain/food/numbers'
import { offPageUrl } from '../../domain/food/offProduct'

type Props = {
  code: string
  /** Without this only the source line is shown. */
  per100?: { kcal: number; measure: 'g' | 'ml' }
  doubtful?: boolean
  children?: ReactNode
}

export function OffSource({ code, per100, doubtful, children }: Props) {
  return (
    <div className="flex flex-col gap-2 text-sm">
      {doubtful && (
        <p role="alert" className="m-0 rounded-xl bg-powerbg px-3.5 py-3 font-semibold text-power">
          Estos valores no cierran. Mirá la etiqueta antes de anotar.
        </p>
      )}
      {per100 && <p className="m-0">{`${formatInt(per100.kcal)} kcal cada 100 ${per100.measure}`}</p>}
      <p className="m-0 text-muted">
        Datos de <a href={offPageUrl(code)} target="_blank" rel="noreferrer" className="text-accent underline">Open Food Facts</a>
        {' '}(ODbL), cargados por la gente.
      </p>
      {per100 && <p className="m-0 font-semibold">Compará con la etiqueta.</p>}
      {children}
    </div>
  )
}
