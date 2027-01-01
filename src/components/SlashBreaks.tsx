import { Fragment } from 'react'

/**
 * The usual text, with permission to break the line after each "/": a list of percentages or kilos has no spaces and
 * got cut off on small screens. The `<wbr>` adds no characters: it reads and copies the same.
 */
export function SlashBreaks({ text }: { text: string }) {
  return text.split('/').map((part, i) => (
    <Fragment key={i}>
      {i > 0 && <>/<wbr /></>}
      {part}
    </Fragment>
  ))
}
