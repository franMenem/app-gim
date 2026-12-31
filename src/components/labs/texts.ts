/** The "Análisis" texts used by more than one screen, and those of the checks on entry. */
import type { CheckCode } from '../../domain/labs/checks'
import type { LabSample } from '../../domain/labs/types'

export const PRIVACY = 'Son datos de salud. Se guardan en tu cuenta; quien administra la app puede verlos. La app compara con el rango de tu laboratorio: no diagnostica ni reemplaza al médico.'
export const REJECTED = 'No se pudo subir. Lo último que cargaste está solo en este teléfono.'
export const GONE = 'Este análisis se borró'
export const REVIEW_WARNING = 'La app no sabe qué tan importante es un valor. Preguntale a tu médico cuándo verlo. Si el laboratorio te llamó o te sentís mal, no esperes: andá a una guardia o llamá al 107 (donde esté disponible) o a emergencias de tu zona.'
export const ALERT_WARNING = 'Llamá ahora al laboratorio o a tu médico, sin esperar un turno. Si te sentís mal, andá a una guardia o llamá al 107 (donde esté disponible) o a emergencias de tu zona.'

export const SAMPLES: Array<[LabSample, string]> = [['sangre', 'Sangre'], ['orina', 'Orina'], ['otra', 'Otra']]
export const sampleLabel = (sample: LabSample) => SAMPLES.find(([value]) => value === sample)![1]

/** The name as shown: for samples other than blood, with the sample. */
export const displayName = ({ name, sample }: { name: string; sample: LabSample }) =>
  sample === 'sangre' ? name : `${name} (${sample})`

export const ISSUE_TEXT: Record<CheckCode, string> = {
  'far-from-range': '¿Está bien copiado? Es al menos 10 veces mayor o menor que el límite de la referencia.',
  'big-change': '¿Está bien copiado? Es al menos 10 veces mayor o menor que el anterior.',
  'missing-unit': 'Falta la unidad, y en el análisis anterior la tenía.',
  'review-lab-mark': 'El laboratorio marcó este valor. ¿Están bien copiados el valor y la referencia?',
  'duplicate-row': 'Hay dos renglones con el mismo nombre, muestra y unidad.',
  'ambiguous-number': 'Decinos qué número es el que tiene punto.',
  'missing-alert': 'Decinos si la marca es un aviso de alerta.',
  'inverted-limits': 'En la referencia, el primer número es mayor que el segundo.',
  'missing-name': 'Hay un resultado con valor y sin nombre.',
  'future-date': 'La fecha de extracción no puede ser futura.',
  'missing-date': 'Poné la fecha de extracción.',
}
