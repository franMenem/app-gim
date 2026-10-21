/** Segundos que se espera antes de liberar la URL de una descarga: Safari la necesita viva un rato. */
const REVOKE_AFTER_MS = 10_000

function download(file: File): void {
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = file.name
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_AFTER_MS)
}

/**
 * Ofrece el archivo con la hoja de compartir del sistema (iPhone: guardar en Archivos, mail, WhatsApp).
 * Donde no está disponible, o si compartir falla por otro motivo que cancelar, lo descarga.
 */
export async function shareOrDownload(file: File): Promise<'shared' | 'downloaded' | 'cancelled'> {
  if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: file.name })
      return 'shared'
    } catch (error) {
      if ((error as { name?: string } | null)?.name === 'AbortError') return 'cancelled'
      // cualquier otro error (p. ej. NotAllowedError por perder el gesto del toque): se descarga igual
    }
  }
  download(file)
  return 'downloaded'
}
