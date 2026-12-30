/** Qué hacer con el código de un producto: primero lo que ya está en el teléfono y recién después la consulta. */
import { eanId, offId } from '../../domain/food/barcode'
import { offOption } from '../../domain/food/offProduct'
import type { FoodOption } from '../../domain/food/search'
import type { FoodRepo } from '../repositories'
import { fetchOffProduct } from './client'

export type Lookup =
  | { kind: 'own' | 'eaten'; foodId: string }
  | { kind: 'found'; foodId: string; option: FoodOption; doubtful: boolean }
  | { kind: 'noKcal'; name?: string }
  | { kind: 'missing' } | { kind: 'offline' } | { kind: 'unavailable' }

export async function lookupCode(code: string, repo: Pick<FoodRepo, 'customFood' | 'entriesOf'>,
  signal?: AbortSignal): Promise<Lookup> {
  const own = eanId(code)
  if (await repo.customFood(own)) return { kind: 'own', foodId: own }
  const off = offId(code)
  if ((await repo.entriesOf([off])).length > 0) return { kind: 'eaten', foodId: off }

  const answer = await fetchOffProduct(code, signal)
  if (answer.kind !== 'ok') return answer
  return { kind: 'found', foodId: off, option: offOption(answer.product), doubtful: answer.product.doubtful }
}
