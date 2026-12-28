import { useState } from 'react'
import { useSnapshotFile } from '../data/hooks'
import { shareOrDownload } from '../lib/share'
import { link, warnBox } from './accountStyles'

/** La copia que quedó de antes de sumar los datos, si hay una en la base de la página. */
export function SnapshotDownload({ onUse }: { onUse?(): void }) {
  const file = useSnapshotFile()
  const [failed, setFailed] = useState(false)
  if (!file) return null

  /** Va directo desde el toque, con el archivo ya armado: si no, Safari no abre la hoja de compartir. */
  function download() {
    if (!file) return
    onUse?.()
    setFailed(false)
    shareOrDownload(file).catch(() => setFailed(true))
  }

  return (
    <>
      <button type="button" onClick={download} className={link}>Bajar la copia de antes de sumar los datos</button>
      {failed && <p role="alert" className={warnBox}>No se pudo bajar la copia. Probá de nuevo.</p>}
    </>
  )
}
