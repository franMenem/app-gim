import { db } from './db'
import { createFoodRepo } from './dexie/food'
import { createHistoryRepo } from './dexie/history'
import { createMetaRepo } from './dexie/meta'
import { createRoutineRepo } from './dexie/routines'
import { createSessionRepo } from './dexie/sessions'
import type { Repos } from './repositories'

/** Arma los repositorios sobre la única instancia `db`. */
export function createRepos(): Repos {
  return {
    routines: createRoutineRepo(db),
    sessions: createSessionRepo(db),
    history: createHistoryRepo(db),
    meta: createMetaRepo(db),
    food: createFoodRepo(db),
  }
}
