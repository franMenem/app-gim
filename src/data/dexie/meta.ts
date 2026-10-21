import type { GymDb } from '../db'
import type { MetaRepo } from '../repositories'

export function createMetaRepo(db: GymDb): MetaRepo {
  return {
    async get(key) {
      return (await db.meta.get(key))?.value
    },
    async set(key, value) {
      if (value === undefined) await db.meta.delete(key)
      else await db.meta.put({ key, value })
    },
  }
}
