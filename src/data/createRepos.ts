import { db } from './db'
import { createAliasRepo } from './dexie/aliases'
import { createDietRepo } from './dexie/diet'
import { createFoodRepo } from './dexie/food'
import { createHistoryRepo } from './dexie/history'
import { createLabRepo } from './dexie/labs'
import { createMaxRepo } from './dexie/maxes'
import { createMetaRepo } from './dexie/meta'
import { createProfileRepo } from './dexie/profile'
import { createReminderRepo } from './dexie/reminders'
import { createRoutineRepo } from './dexie/routines'
import { createRunRepo } from './dexie/runs'
import { createSessionRepo } from './dexie/sessions'
import { createWaterRepo } from './dexie/water'
import type { Repos } from './repositories'

/** Arma los repositorios sobre la única instancia `db`. */
export function createRepos(): Repos {
  return {
    aliases: createAliasRepo(db),
    routines: createRoutineRepo(db),
    sessions: createSessionRepo(db),
    history: createHistoryRepo(db),
    maxes: createMaxRepo(db),
    meta: createMetaRepo(db),
    reminders: createReminderRepo(db),
    food: createFoodRepo(db),
    water: createWaterRepo(db),
    diet: createDietRepo(db),
    runs: createRunRepo(db),
    profile: createProfileRepo(db),
    labs: createLabRepo(db),
  }
}
