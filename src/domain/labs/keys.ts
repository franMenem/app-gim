import { exerciseKey } from '../text'

/** Para comparar nombres y textos: sin contar mayúsculas, acentos ni espacios. */
export function textKey(text: string | undefined): string {
  return exerciseKey(text ?? '').replace(/ /g, '')
}

/**
 * Para comparar unidades: sin contar espacios ni mayúsculas, con una lista cerrada de escrituras
 * equivalentes. La mayúscula sí cuenta donde cambia la unidad: "G/L" (giga) no es "g/L" (gramos), y
 * "MU" o "MUI" (mega) no es "mU" o "mUI" (mili).
 */
export function unitKey(unit: string | undefined): string {
  return (unit ?? '')
    .replace(/\s+/g, '')
    .replace(/(^|[^a-z])G(?=\/l(?![a-z]))/gi, (all, before: string) => (all.endsWith('G') ? `${before}giga:` : all))
    .replace(/(^|[^a-z])M(?=(?:u|ui|iu)(?![a-z]))/gi, (all, before: string) => (all.endsWith('M') ? `${before}mega:` : all))
    .toLowerCase()
    .replace(/(^|[^a-z])gr(?![a-z])/g, '$1g') // "gr" es gramos; el giga ya quedó aparte en el primer paso
    .replace(/μ/g, 'µ') // mu griega y signo micro: la misma letra
    .replace(/iu/g, 'ui')
    .replace(/mm³/g, 'mm3')
    .replace(/(^|[^a-z])(?:mc|µ)(?=(?:g|ui|l|mol)(?![a-z]))/g, '$1u')
}
