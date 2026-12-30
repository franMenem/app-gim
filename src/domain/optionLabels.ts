/** Un nombre largo en una opción de `<select>` la ensancha; el nombre entero se muestra aparte. */
export const MAX = 32
const MAX_BLOCK = 16

/** Corta por el medio: lo que distingue dos nombres largos suele estar al final. */
export function middleCut(text: string, max: number): string {
  const chars = Array.from(text)
  if (chars.length <= max) return text
  const head = Math.ceil((max - 1) / 2)
  return `${chars.slice(0, head).join('').trimEnd()}…${chars.slice(chars.length - (max - 1 - head)).join('').trimStart()}`
}

/** Corta por el final: para cuando otra cosa ya distingue las opciones. */
export function endCut(text: string, max: number): string {
  const chars = Array.from(text)
  return chars.length <= max ? text : `${chars.slice(0, max - 1).join('').trimEnd()}…`
}

/** El texto de cada opción. Con el mismo nombre dos veces lleva el bloque; si cortados quedan iguales, un número. */
export function optionLabels(items: { name: string; block: string }[]): { full: string; short: string }[] {
  const labels = items.map(({ name, block }) => {
    const repeated = items.filter((i) => i.name === name).length > 1
    const suffix = repeated ? ` (${middleCut(block, MAX_BLOCK)})` : ''
    return { full: repeated ? `${name} (${block})` : name, short: middleCut(name, MAX - suffix.length) + suffix }
  })
  return numberAlike(labels)
}

/** Dos textos distintos que cortados quedan iguales llevan un número adelante. */
export function numberAlike(labels: { full: string; short: string }[]): { full: string; short: string }[] {
  return labels.map(({ full, short }) => {
    const alike = [...new Set(labels.filter((l) => l.short === short).map((l) => l.full))]
    return { full, short: alike.length > 1 ? `${alike.indexOf(full) + 1}. ${short}` : short }
  })
}
