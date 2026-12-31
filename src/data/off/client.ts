/** The Open Food Facts lookup: only the barcode travels, once and without retries. */
import { parseOffProduct, type OffParsed } from '../../domain/food/offProduct'

export const OFF_TIMEOUT_MS = 8000

export type OffAnswer = OffParsed | { kind: 'missing' } | { kind: 'offline' } | { kind: 'unavailable' }

const FIELDS = 'product_name,product_name_es,brands,nutriments,serving_quantity,serving_quantity_unit,' +
  'product_quantity_unit,nutrition_data_per'

type Body = { result?: { id?: unknown }; product?: unknown } | null

export async function fetchOffProduct(code: string, signal?: AbortSignal): Promise<OffAnswer> {
  if (signal?.aborted) return { kind: 'unavailable' }
  if (!navigator.onLine) return { kind: 'offline' }

  const controller = new AbortController()
  const abort = () => controller.abort()
  const timer = setTimeout(abort, OFF_TIMEOUT_MS)
  signal?.addEventListener('abort', abort)
  try {
    const response = await fetch(`https://world.openfoodfacts.org/api/v3.4/product/${code}.json?fields=${FIELDS}`,
      { credentials: 'omit', referrerPolicy: 'no-referrer', signal: controller.signal })
    const body = (await response.json()) as Body
    // "not there" only if the body says so: any old 404 is a failure
    if (body?.result?.id === 'product_not_found') return { kind: 'missing' }
    if (!response.ok || !body?.product) return { kind: 'unavailable' }
    return parseOffProduct(code, body.product)
  } catch {
    return { kind: 'unavailable' } // rate limit, outage, network failure, delay or broken response
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', abort)
  }
}
