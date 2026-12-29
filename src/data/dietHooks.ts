import { useLiveQuery } from 'dexie-react-hooks'
import type { DietDay, DietNote } from '../domain/types'
import { useCloudContext } from './cloudContext'
import { useFirstSync, type FirstSync } from './hooks'
import { useRepos } from './ReposProvider'
import { CURSOR_KEY } from './sync/track'

/* Como en `foodHooks.ts`: `undefined` mientras se lee; `null` si lo pedido no está. */

/** Los tipos de día, en su orden. */
export function useDietDays(): DietDay[] | undefined {
  const { diet } = useRepos()
  return useLiveQuery(() => diet.list(), [diet])
}

export function useDietNote(): DietNote | null | undefined {
  const { diet } = useRepos()
  return useLiveQuery(async () => (await diet.note()) ?? null, [diet])
}

/**
 * Si la dieta y las pautas de la cuenta ya llegaron. Además de la primera sincronización, vale para un teléfono que
 * ya sincronizaba y recién se actualizó: hasta que no baje con las tablas nuevas, editar podría pisar la cuenta.
 */
export function useDietSync(): FirstSync | undefined {
  const { db } = useCloudContext()
  const pulled = useLiveQuery(async () => ({ done: (await db.meta.get(CURSOR_KEY)) !== undefined }), [db])
  const first = useFirstSync(pulled?.done)
  return pulled && first
}

/** `null` si ese tipo de día no está; con `id` vacío no se busca ninguno. */
export function useDietDay(id: string): DietDay | null | undefined {
  const { diet } = useRepos()
  // solo vale lo leído para el id pedido (ver `useKeyed` en `foodHooks.ts`)
  const found = useLiveQuery(async () => ({ id, day: (id && (await diet.get(id))) || null }), [diet, id])
  return found?.id === id ? found.day : undefined
}
