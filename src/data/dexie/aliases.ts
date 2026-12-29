import type { GymDb } from '../db'
import { bodyFrom, rmOf } from '../../domain/bodyweight'
import type { AliasRepo, ItemEdit, NameStats, RenamePlace, RenameQuestion, RenameResult } from '../repositories'
import { nextStamp, trackDelete, trackPut } from '../sync/track'
import { exerciseNames, separationIds, type ExerciseNames } from '../../domain/aliases'
import { renameItem, renameKind } from '../../domain/rename'
import { currentMax } from '../../domain/rm'
import { exerciseKey } from '../../domain/text'
import type { ExerciseAlias, RoutineItem } from '../../domain/types'

export const readNames = async (db: GymDb): Promise<ExerciseNames> => exerciseNames(await db.exerciseAliases.toArray())

export function createAliasRepo(db: GymDb): AliasRepo {
  return {
    list: () => db.exerciseAliases.toArray(),

    async separate(key) {
      await db.transaction('rw', db.exerciseAliases, db.bodyweightExercises, db.outbox, db.meta, async () => {
        const all = await db.exerciseAliases.toArray()
        const gone = separationIds(all, key).filter((id) => all.some((a) => a.id === id))
        if (gone.length === 0) return
        const together = exerciseNames(all).keysOf(key)
        const marked = await isMarked(db, together)
        await db.exerciseAliases.bulkDelete(gone)
        const updatedAt = await nextStamp(db)
        await trackDelete(db, 'exerciseAliases', gone.map((id) => ({ id, updatedAt })))
        if (marked) await markEach(db, together, all)
      })
    },
  }
}

const isMarked = async (db: GymDb, keys: string[]) => (await db.bodyweightExercises.bulkGet(keys)).some(Boolean)

/**
 * Lo que se separa sigue contando el peso corporal: la marca pudo quedar solo del lado del otro nombre, y sin ella un
 * RM que cuenta el cuerpo se leería como todo lastre, con muchos más kilos.
 */
async function markEach(db: GymDb, keys: string[], before: ExerciseAlias[]): Promise<void> {
  const after = await readNames(db)
  for (const root of new Set(keys.map((key) => after.keyOf(key)))) {
    if (await isMarked(db, after.keysOf(root))) continue
    const exerciseName = before.find((a) => exerciseKey(a.toName) === root)?.toName ?? before.find((a) => a.id === root)?.fromName ?? root
    const stamp = await nextStamp(db)
    const row = { id: root, exerciseName, createdAt: stamp, updatedAt: stamp }
    await db.bodyweightExercises.put(row)
    await trackPut(db, 'bodyweightExercises', [row])
  }
}

/** Todo lo que lee o escribe `saveRenamedItem`, para abrir la transacción. */
export const renameTables = (db: GymDb) =>
  [db.routines, db.routineDays, db.routineItems, db.setLogs, db.exerciseMaxes, db.exerciseAliases, db.outbox, db.meta,
    db.bodyWeights, db.bodyweightExercises]

async function statsOf(db: GymDb, keys: string[]): Promise<NameStats> {
  const logs = (await Promise.all(keys.map((key) =>
    db.setLogs.where('[exerciseKey+doneAt]').between([key, ''], [key, '￿']).toArray()))).flat()
  const max = currentMax(await db.exerciseMaxes.where('exerciseKey').anyOf(keys).toArray())
  const marked = await isMarked(db, keys)
  const rm = rmOf(max, marked ? bodyFrom(await db.bodyWeights.toArray(), new Date()) : undefined)
  return {
    sessions: new Set(logs.map((l) => l.sessionId)).size,
    ...(rm.lastreKg !== undefined ? { maxKg: rm.lastreKg } : {}),
    ...(rm.totalKg !== undefined ? { totalKg: rm.totalKg } : {}),
  }
}

async function placesOf(db: GymDb, items: RoutineItem[]): Promise<RenamePlace[]> {
  const days = new Map((await db.routineDays.toArray()).map((d) => [d.id, d]))
  const routines = new Map((await db.routines.toArray()).map((r) => [r.id, r]))
  return items
    .flatMap((item) => {
      const day = days.get(item.dayId)
      const routine = day && routines.get(day.routineId)
      return day && routine ? [{ item, day, routine }] : []
    })
    .sort((a, b) => a.day.position - b.day.position || a.item.position - b.item.position)
    .map(({ day, routine }) => ({ routineId: routine.id, routine: routine.name, day: day.name }))
}

/** La hora, o 1 ms más que el cambio de nombre más nuevo ya visto: un reloj atrasado no puede desordenarlos. */
function nextRenameAt(all: ExerciseAlias[]): string {
  const newest = all.reduce((max, a) => Math.max(max, Date.parse(a.renamedAt) || 0), 0)
  return new Date(Math.max(Date.now(), newest + 1)).toISOString()
}

/**
 * Guarda un ejercicio cuyo nombre se tocó: lo que cambia en los ejercicios y la equivalencia. Se llama dentro de una
 * transacción sobre `renameTables`. `item` es lo escrito; `stored`, lo que hay guardado.
 */
export async function saveRenamedItem(
  db: GymDb, stored: RoutineItem, item: RoutineItem, { openedWith, answer }: NonNullable<ItemEdit['name']>,
): Promise<RenameResult> {
  const all = await db.exerciseAliases.toArray()
  const names = exerciseNames(all)
  const typed = item.name
  const before = exerciseKey(openedWith)
  const after = exerciseKey(typed)
  const root = names.keyOf(openedWith)
  const kind = renameKind(names, openedWith, typed)
  const asks = kind === 'ask' || kind === 'reserved'
  if (answer && answer.kind !== kind && !asks) return { status: 'changed' }
  // la hoja nombraba a este ejercicio de otra forma: lo que se contestó no era sobre lo que hay ahora
  if (answer && answer.current !== names.show(typed)) return { status: 'changed' }

  const joinedKeys = [...new Set([...names.keysOf(openedWith), ...names.keysOf(typed)])]
  const join = asks && answer?.kind === kind && answer.same
  // con un nombre reservado manda el nombre actual de ese otro ejercicio, no el escrito
  const target = kind === 'reserved' ? names.show(typed) : typed

  if (asks && (!answer || answer.kind !== kind || (kind === 'reserved' && !answer.same))) {
    const keys = new Set(joinedKeys)
    const others = (await db.routineItems.toArray()).filter((i) => i.id !== item.id && renameItem(i, keys, target) !== i)
    const { maxKg: joinedMax, totalKg: joinedTotal } = await statsOf(db, joinedKeys)
    const mixed = (await isMarked(db, names.keysOf(openedWith))) !== (await isMarked(db, names.keysOf(typed)))
    const question: RenameQuestion = {
      kind, from: openedWith, to: typed, current: names.show(typed),
      places: await placesOf(db, [stored, ...others]),
      old: await statsOf(db, names.keysOf(openedWith)),
      next: await statsOf(db, names.keysOf(typed)),
      ...(joinedMax !== undefined ? { joinedMaxKg: joinedMax } : {}),
      ...(joinedTotal !== undefined ? { joinedTotalKg: joinedTotal } : {}),
      ...(mixed ? { mixedBody: true as const } : {}),
    }
    return { status: 'question', question }
  }

  const keys = new Set(
    join ? joinedKeys
      : kind === 'respell' || kind === 'revert' ? names.keysOf(openedWith)
        : kind === 'respellFormer' ? [before]
          : [],
  )
  const stamp = await nextStamp(db)
  const edited = keys.size === 0 ? item : renameItem(item, keys, target, true)
  const others = keys.size === 0 ? [] : (await db.routineItems.toArray())
    .filter((i) => i.id !== item.id)
    .flatMap((i) => {
      const renamed = renameItem(i, keys, target)
      return renamed === i ? [] : [{ ...renamed, updatedAt: stamp }]
    })
  const items = [{ ...edited, createdAt: stored.createdAt, updatedAt: stamp }, ...others]
  await db.routineItems.bulkPut(items)
  await trackPut(db, 'routineItems', items)

  const putAlias = async (alias: ExerciseAlias) => {
    await db.exerciseAliases.put(alias)
    await trackPut(db, 'exerciseAliases', [alias])
  }
  /** Una equivalencia nueva desde la raíz del grupo, así se mueve entero y nada queda colgando. */
  const moveRoot = async () => {
    const existing = all.find((a) => a.id === root)
    await putAlias({
      id: root, fromName: names.show(openedWith), toName: target, renamedAt: nextRenameAt(all),
      createdAt: existing?.createdAt ?? new Date().toISOString(), updatedAt: stamp,
    })
  }
  /** El nombre actual escrito de otra forma: no cambia `renamedAt`, para no alterar el orden de los cambios. */
  const respellCurrent = async () => {
    const newest = names.formerNames(openedWith).find((a) => exerciseKey(a.toName) === root)
    if (newest && newest.toName !== target) await putAlias({ ...newest, toName: target, updatedAt: stamp })
  }

  if (join) await moveRoot()
  else if (kind === 'respell') await respellCurrent()
  else if (kind === 'revert' && after === root) await respellCurrent()
  // La equivalencia de `after` queda: la nueva es más nueva y la regla de círculos la ignora. Borrarla soltaría la
  // historia si otro dispositivo, sin señal, está cambiando este mismo nombre por un tercero.
  else if (kind === 'revert') await moveRoot()
  return { status: 'saved' }
}
