import { exerciseKey } from '../text'

/** For comparing names and texts: ignoring case, accents and spaces. */
export function textKey(text: string | undefined): string {
  return exerciseKey(text ?? '').replace(/ /g, '')
}

/**
 * For comparing units: ignoring spaces and case, with a closed list of equivalent
 * spellings. Uppercase does count where it changes the unit: "G/L" (giga) is not "g/L" (grams), and
 * "MU" or "MUI" (mega) is not "mU" or "mUI" (milli).
 */
export function unitKey(unit: string | undefined): string {
  return (unit ?? '')
    .replace(/\s+/g, '')
    .replace(/(^|[^a-z])G(?=\/l(?![a-z]))/gi, (all, before: string) => (all.endsWith('G') ? `${before}giga:` : all))
    .replace(/(^|[^a-z])M(?=(?:u|ui|iu)(?![a-z]))/gi, (all, before: string) => (all.endsWith('M') ? `${before}mega:` : all))
    .toLowerCase()
    .replace(/(^|[^a-z])gr(?![a-z])/g, '$1g') // "gr" is grams; giga was already set apart in the first step
    .replace(/μ/g, 'µ') // Greek mu and micro sign: the same letter
    .replace(/iu/g, 'ui')
    .replace(/mm³/g, 'mm3')
    .replace(/(^|[^a-z])(?:mc|µ)(?=(?:g|ui|l|mol)(?![a-z]))/g, '$1u')
}
