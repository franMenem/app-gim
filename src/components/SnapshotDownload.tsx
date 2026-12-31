import { useState } from 'react'
import { useSnapshotFile } from '../data/hooks'
import { shareOrDownload } from '../lib/share'
import { link, warnBox } from './accountStyles'

/** The copy kept from before the data was added, if there is one in the page's database. */
export function SnapshotDownload({ onUse }: { onUse?(): void }) {
  const file = useSnapshotFile()
  const [failed, setFailed] = useState(false)
  if (!file) return null

  /** It goes straight from the tap, with the file already built: otherwise Safari does not open the share sheet. */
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
