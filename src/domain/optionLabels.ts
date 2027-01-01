/** A long name in a `<select>` option widens it; the whole name is shown separately. */
export const MAX = 32
const MAX_BLOCK = 16

/** Cuts in the middle: what tells two long names apart is usually at the end. */
export function middleCut(text: string, max: number): string {
  const chars = Array.from(text)
  if (chars.length <= max) return text
  const head = Math.ceil((max - 1) / 2)
  return `${chars.slice(0, head).join('').trimEnd()}…${chars.slice(chars.length - (max - 1 - head)).join('').trimStart()}`
}

/** Cuts at the end: for when something else already tells the options apart. */
export function endCut(text: string, max: number): string {
  const chars = Array.from(text)
  return chars.length <= max ? text : `${chars.slice(0, max - 1).join('').trimEnd()}…`
}

/** The text of each option. With the same name twice it carries the block; if equal once cut, a number. */
export function optionLabels(items: { name: string; block: string }[]): { full: string; short: string }[] {
  const labels = items.map(({ name, block }) => {
    const repeated = items.filter((i) => i.name === name).length > 1
    const suffix = repeated ? ` (${middleCut(block, MAX_BLOCK)})` : ''
    return { full: repeated ? `${name} (${block})` : name, short: middleCut(name, MAX - suffix.length) + suffix }
  })
  return numberAlike(labels)
}

/** Two different texts that end up equal once cut get a number in front. */
export function numberAlike(labels: { full: string; short: string }[]): { full: string; short: string }[] {
  return labels.map(({ full, short }) => {
    const alike = [...new Set(labels.filter((l) => l.short === short).map((l) => l.full))]
    return { full, short: alike.length > 1 ? `${alike.indexOf(full) + 1}. ${short}` : short }
  })
}
