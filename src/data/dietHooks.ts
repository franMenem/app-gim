import { useLiveQuery } from 'dexie-react-hooks'
import type { DietDay, DietNote } from '../domain/types'
import { useCloudContext } from './cloudContext'
import { useFirstSync, type FirstSync } from './hooks'
import { useRepos } from './ReposProvider'
import { CURSOR_KEY } from './sync/track'

/* As in `foodHooks.ts`: `undefined` while reading; `null` if what was asked for is not there. */

/** The day types, in their order. */
export function useDietDays(): DietDay[] | undefined {
  const { diet } = useRepos()
  return useLiveQuery(() => diet.list(), [diet])
}

export function useDietNote(): DietNote | null | undefined {
  const { diet } = useRepos()
  return useLiveQuery(async () => (await diet.note()) ?? null, [diet])
}

/**
 * Whether the account's diet and guidelines have already arrived. Besides the first sync, it covers a phone that was
 * already syncing and was just updated: until it downloads with the new tables, editing could overwrite the account.
 */
export function useDietSync(): FirstSync | undefined {
  const { db } = useCloudContext()
  const pulled = useLiveQuery(async () => ({ done: (await db.meta.get(CURSOR_KEY)) !== undefined }), [db])
  const first = useFirstSync(pulled?.done)
  return pulled && first
}

/** `null` if that day type is not there; with an empty `id` none is looked up. */
export function useDietDay(id: string): DietDay | null | undefined {
  const { diet } = useRepos()
  // only what was read for the requested id counts (see `useKeyed` in `foodHooks.ts`)
  const found = useLiveQuery(async () => ({ id, day: (id && (await diet.get(id))) || null }), [diet, id])
  return found?.id === id ? found.day : undefined
}
