/** El pedido de lectura de una etiqueta. Solo viaja la foto. */
import type { LabelResult } from '../../domain/food/labelReading'
import { ApiError, isObject } from '../sync/client'
import type { Post } from '../sync/http'

export type LabelFailure = 'unreadable' | 'offline' | 'month_cap' | 'unavailable' | 'no_access' | 'failed'

export class LabelError extends Error {
  constructor(readonly failure: LabelFailure) {
    super(failure)
    this.name = 'LabelError'
  }
}

export async function readLabel(post: Post, image: string): Promise<LabelResult> {
  const { status, text } = await post('/api/food-ai/label', { image }).catch((error: unknown) => {
    // `post` informa como falta de señal también su espera de 30 s: solo lo es si el teléfono lo dice
    throw new LabelError(error instanceof ApiError && error.kind === 'offline' && !navigator.onLine ? 'offline' : 'failed')
  })
  let body: unknown
  try {
    body = JSON.parse(text)
  } catch {
    body = undefined
  }
  if (status === 200 && isLabelResult(body)) return body
  throw new LabelError(failureFor(status, isObject(body) ? body.code : undefined))
}

function failureFor(status: number, code: unknown): LabelFailure {
  if (status === 401) return 'no_access'
  if (code === 'unreadable' || code === 'month_cap' || code === 'unavailable') return code
  return code === 'not_owner' ? 'unavailable' : 'failed'
}

const isNumberOrNull = (v: unknown) => v === null || typeof v === 'number'

function isLabelResult(v: unknown): v is LabelResult {
  return isObject(v) && (v.name === null || typeof v.name === 'string') && (v.basis === 'portion' || v.basis === 'hundred')
    && (v.measure === 'g' || v.measure === 'ml') && typeof v.mismatch === 'boolean'
    && isNumberOrNull(v.portion) && isNumberOrNull(v.kcal) && isNumberOrNull(v.protein)
}
