export const BROKEN_ACCENTS_MESSAGE = 'No pude leer las tildes del archivo. Guardalo como CSV UTF-8 y volvé a elegirlo.'

/**
 * Reads a text file as UTF-8; if it is not valid UTF-8 (Excel in Spanish saves in Windows-1252),
 * it reads it as Windows-1252. If replacement characters (U+FFFD) remain anyway, it throws the message for the user.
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
