/** Cómo se vuelca al formulario lo que se leyó de la foto de una etiqueta. */
import type { CustomDraft } from './customFood'
import { formatExact } from './numbers'

/** La respuesta de la ruta: el mismo `LabelResult` del servidor. */
export type LabelResult = { name: string | null; basis: 'portion' | 'hundred'; measure: 'g' | 'ml'
  portion: number | null; kcal: number | null; protein: number | null; mismatch: boolean }

export type UnreadField = 'portion' | 'kcal' | 'protein'
const NUMBERS: UnreadField[] = ['portion', 'kcal', 'protein']

/** Base, medida y números se reemplazan juntos, así no se mezclan dos bases. El nombre, solo si estaba vacío. */
export function applyReading(draft: CustomDraft, result: LabelResult): { draft: CustomDraft; unread: UnreadField[] } {
  const text = (value: number | null) => (value === null ? '' : formatExact(value))
  return {
    draft: {
      name: draft.name.trim() === '' && result.name ? result.name : draft.name,
      basis: result.basis,
      measure: result.measure,
      portion: text(result.portion),
      kcal: text(result.kcal),
      protein: text(result.protein),
    },
    unread: NUMBERS.filter((field) => result[field] === null),
  }
}
