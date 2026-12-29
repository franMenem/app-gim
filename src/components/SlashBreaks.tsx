import { Fragment } from 'react'

/**
 * El texto de siempre, con permiso para cortar el renglón después de cada "/": una lista de porcentajes o de kilos no
 * tiene espacios y en pantallas chicas se cortaba. El `<wbr>` no suma caracteres: se lee y se copia igual.
 */
export function SlashBreaks({ text }: { text: string }) {
  return text.split('/').map((part, i) => (
    <Fragment key={i}>
      {i > 0 && <>/<wbr /></>}
      {part}
    </Fragment>
  ))
}
