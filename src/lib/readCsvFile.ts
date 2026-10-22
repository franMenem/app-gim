export const BROKEN_ACCENTS_MESSAGE = 'No pude leer las tildes del archivo. Guardalo como CSV UTF-8 y volvé a elegirlo.'

/**
 * Lee un archivo de texto como UTF-8; si no es UTF-8 válido (Excel en español guarda en Windows-1252),
 * lo lee como Windows-1252. Si igual quedan caracteres de reemplazo (U+FFFD), lanza el mensaje para el usuario.
 */
export async function readCsvFile(file: Blob): Promise<string> {
  const bytes = await file.arrayBuffer()
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    text = new TextDecoder('windows-1252').decode(bytes)
  }
  if (text.includes('�')) throw new Error(BROKEN_ACCENTS_MESSAGE)
  return text
}
