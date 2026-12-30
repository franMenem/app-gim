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

export const canShareLink = (): boolean => typeof navigator.share === 'function'

/**
 * Abre la hoja de compartir con el link. Va directo desde el toque, sin esperar nada antes: si no, Safari no la abre.
 * Cancelarla no es un error.
 */
export async function shareLink(url: string): Promise<void> {
  try {
    await navigator.share({ url })
  } catch (error) {
    if ((error as { name?: string } | null)?.name !== 'AbortError') throw error
  }
}

/** Lo mismo con un texto. */
export async function shareText(text: string): Promise<void> {
  try {
    await navigator.share({ text })
  } catch (error) {
    if ((error as { name?: string } | null)?.name !== 'AbortError') throw error
  }
}

/** Copia al portapapeles; falla si el navegador no deja. También va directo desde el toque. */
export async function copyText(text: string): Promise<void> {
  await navigator.clipboard.writeText(text)
}
