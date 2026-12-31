/** Seconds to wait before releasing a download's URL: Safari needs it alive for a while. */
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
 * Offers the file with the system share sheet (iPhone: save to Files, mail, WhatsApp).
 * Where it is not available, or if sharing fails for a reason other than cancelling, it downloads it.
 */
export async function shareOrDownload(file: File): Promise<'shared' | 'downloaded' | 'cancelled'> {
  if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: file.name })
      return 'shared'
    } catch (error) {
      if ((error as { name?: string } | null)?.name === 'AbortError') return 'cancelled'
      // any other error (e.g. NotAllowedError for losing the tap's gesture): it downloads anyway
    }
  }
  download(file)
  return 'downloaded'
}

export const canShareLink = (): boolean => typeof navigator.share === 'function'

/**
 * Opens the share sheet with the link. It goes straight from the tap, without waiting for anything first: otherwise
 * Safari does not open it. Cancelling it is not an error.
 */
export async function shareLink(url: string): Promise<void> {
  try {
    await navigator.share({ url })
  } catch (error) {
    if ((error as { name?: string } | null)?.name !== 'AbortError') throw error
  }
}

/** The same with a text. */
export async function shareText(text: string): Promise<void> {
  try {
    await navigator.share({ text })
  } catch (error) {
    if ((error as { name?: string } | null)?.name !== 'AbortError') throw error
  }
}

/** Copies to the clipboard; fails if the browser does not allow it. It also goes straight from the tap. */
export async function copyText(text: string): Promise<void> {
  await navigator.clipboard.writeText(text)
}
