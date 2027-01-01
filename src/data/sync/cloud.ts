/** Leaving a database syncing, and retrying what the server rejected. */
import type { GymDb } from '../db'
import type { SyncApi } from './client'
import { syncNow } from './engine'
import type { SyncOutcome } from './protocol'
import { CURSOR_KEY } from './track'

const APP_VERSION = 'appVersion'

/** The database is left syncing, just signed in: the previous problem goes away and what was rejected is retried. */
export async function markConnected(db: GymDb): Promise<void> {
  await db.transaction('rw', db.meta, db.outbox, async () => {
    // if it was already connected (access expired), it carries on from where it was
    if (!(await db.meta.get('cloudConnectedAt'))) {
      await db.meta.delete(CURSOR_KEY)
      await db.meta.put({ key: 'cloudConnectedAt', value: new Date().toISOString() })
    }
    await db.meta.delete('syncProblem')
    await unblock(db)
  })
}

/**
 * What was set aside because the server rejected it goes back to the queue: the server or the app may have been
 * fixed.
 */
async function unblock(db: GymDb): Promise<void> {
  // only what was set aside: `modify` over everything would fail on a record without a value
  await db.outbox.filter(annotation => annotation?.blocked !== undefined).modify(annotation => void delete annotation.blocked)
}

/** "Sincronizar ahora": also retries what was rejected. */
export async function retrySync(db: GymDb, api: SyncApi): Promise<SyncOutcome> {
  await unblock(db)
  return syncNow(db, api)
}

/** On starting a new version of the app, what was rejected is retried, only once. */
export async function retryAfterUpdate(db: GymDb, version: string): Promise<void> {
  await db.transaction('rw', db.meta, db.outbox, async () => {
    if ((await db.meta.get(APP_VERSION))?.value === version) return
    await unblock(db)
    await db.meta.put({ key: APP_VERSION, value: version })
  })
}
