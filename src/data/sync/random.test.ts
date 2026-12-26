/**
 * La red principal del sincronizador: corridas al azar con semilla fija. Cada una mezcla operaciones de los dos
 * dispositivos por los repositorios reales, con relojes corridos, cortes en cualquier punto y cambios mientras un
 * pedido está en camino. Al final tienen que quedar iguales. Si falla, imprime la semilla y la secuencia.
 */
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { exportBackup, importBackup } from '../backupService'
import { sampleDraft } from '../testFixtures'
import type { BackupV1 } from '../../domain/backup'
import type { SetLog } from '../../domain/types'
import { connectCloud, disconnectCloud } from './cloud'
import { syncNow } from './engine'
import { createFakeServer, FAKE_CODE, type FakeServer } from './fakeServer'
import { clearDevice, createDevice, snapshot, type Device } from './testDevices'
import { SYNCED_TABLES } from './track'

const RUNS = 200
const FIRST_SEED = 1
const MIN = 60_000

function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Veces que un dispositivo subió, con la misma fecha, un contenido distinto del que ya tenía el servidor: los dos
 * hicieron el mismo arreglo automático (+1 ms) con datos distintos. Las corridas tienen que pasar por ese caso.
 */
let ties = 0

const content = (row: object) => JSON.stringify(Object.entries(row).sort(([x], [y]) => (x < y ? -1 : 1)))

const iphoneDb = 'azar-iphone'
const compuDb = 'azar-compu'
let devices: [Device, Device]

beforeEach(() => vi.useFakeTimers({ toFake: ['Date'] }))
afterEach(() => vi.useRealTimers())

async function run(seed: number): Promise<void> {
  const random = mulberry32(seed)
  const int = (n: number) => Math.floor(random() * n)
  const chance = (p: number) => random() < p
  const pick = <T>(list: T[]): T | undefined => (list.length ? list[int(list.length)] : undefined)
  const trace: string[] = []
  const log = (text: string) => trace.push(text)

  const server: FakeServer = createFakeServer({ pageSize: 2 + int(12) })
  const handle = server.handle
  server.handle = request => {
    for (const change of request.changes) {
      if (change.op !== 'put') continue
      const stored = server.rows.get(`${change.table}:${change.row.id}`)
      if (stored && !stored.deleted && Date.parse(change.row.updatedAt) === stored.updatedAt && content(change.row) !== content(stored.row)) ties++
    }
    return handle(request)
  }
  devices = [createDevice(iphoneDb, server), createDevice(compuDb, server)]
  for (const device of devices) await clearDevice(device)
  const [a, b] = devices
  const name = (d: Device) => (d === a ? 'iphone' : 'compu')
  const batchSize = chance(0.5) ? 3 + int(10) : 200

  let real = Date.parse('2026-12-26T12:00:00.000Z')
  const skew = new Map<Device, number>(devices.map(d => [d, (int(31) - 15) * MIN]))
  log(`relojes: iphone ${skew.get(a)! / MIN} min, compu ${skew.get(b)! / MIN} min; envíos de ${batchSize}`)
  const at = (d: Device) => vi.setSystemTime(new Date(real + skew.get(d)!))
  /** El tiempo avanza de a saltos; a veces nada, para que haya fechas empatadas. */
  const pass = () => {
    real += chance(0.3) ? 0 : chance(0.5) ? int(5) : int(5 * MIN)
  }

  const ticked = new Set<string>()
  const removed = new Set<string>() // destildadas o borradas por una restauración: pueden no estar
  const backups: BackupV1[] = []

  async function operate(d: Device): Promise<void> {
    pass()
    at(d)
    const routines = await d.routines.list()
    const open = await d.sessions.getOpen()
    const items = await d.db.routineItems.toArray()
    const logs = await d.db.setLogs.toArray()
    const kind = int(21)
    const say = (text: string) => log(`${name(d)}: ${text}`)

    if (routines.length === 0 || kind === 0) {
      if (routines.length >= 3) return
      say('importa una rutina')
      await d.routines.importDraft(sampleDraft(), `R${int(1000)}`)
    } else if (kind === 1) {
      const routine = pick(routines)!
      say(`activa ${routine.name}`)
      await d.routines.activate(routine.id)
    } else if (kind === 2) {
      const routine = pick(routines)!
      say(`duración de ${routine.name}`)
      await d.routines.setDuration(routine.id, 1 + int(12))
    } else if (kind === 3) {
      const item = pick(items)
      if (!item) return
      const which = int(4)
      say(`${['renombra', 'agrega junto a', 'borra', 'mueve'][which]} el ejercicio ${item.id.slice(0, 4)}`)
      if (which === 0) await d.routines.updateItem({ ...item, name: `E${int(100)}` })
      else if (which === 1 && (await d.db.routineDays.get(item.dayId))) {
        await d.routines.addItem(item.dayId, { block: 'F', name: `E${int(100)}`, sets: 3, reps: '5', alternatives: [] }, int(4))
      } else if (which === 2) await d.routines.removeItem(item.id)
      else await d.routines.moveItem(item.id, int(4))
    } else if (kind === 4 && chance(0.2)) {
      const routine = pick(routines)!
      say(`borra la rutina ${routine.name}`)
      await d.routines.remove(routine.id)
    } else if (kind <= 6) {
      if (open) return
      const routine = pick(routines)!
      const tree = (await d.routines.getTree(routine.id))!
      const day = pick(tree.days)
      if (!day) return
      say(`empieza ${day.name} de ${routine.name}`)
      const session = await d.sessions.start(routine.id, day.id)
      say(`  sesión ${session.id.slice(0, 4)}`)
    } else if (kind <= 10) {
      if (!open) return
      const set = await tickSome(d, open.id, open.dayId)
      // a veces se arrepiente enseguida: un borrado de algo que el servidor no llegó a conocer
      if (set && chance(0.15)) {
        say(`  y la destilda`)
        removed.add(set.id)
        await d.sessions.removeSet(set.id)
      }
    } else if (kind === 11) {
      const set = pick(logs)
      if (!set) return
      say(`destilda ${set.id.slice(0, 4)}:…#${set.setNumber}`)
      removed.add(set.id)
      await d.sessions.removeSet(set.id)
    } else if (kind === 12) {
      const set: SetLog | undefined = pick(logs)
      if (!set) return
      say(`edita ${set.id.slice(0, 4)}:…#${set.setNumber}`)
      await d.sessions.updateSet({ ...set, weightKg: 20 + int(80) })
    } else if (kind === 13) {
      if (!open) return
      say(`cambia ejercicios en la sesión ${open.id.slice(0, 4)}`)
      await d.sessions.setOverrides(open.id, { swaps: { [pick(items)?.id ?? 'x']: `A${int(10)}` }, joins: [] })
    } else if (kind <= 15) {
      if (!open) return
      say(`termina la sesión ${open.id.slice(0, 4)}`)
      await d.sessions.finish(open.id, chance(0.5) ? { heelPain: int(11), notes: `n${int(100)}` } : {})
    } else if (kind === 16) {
      if (!open || logs.some(l => l.sessionId === open.id)) return
      say(`descarta la sesión ${open.id.slice(0, 4)}`)
      await d.sessions.discard(open.id)
    } else if (kind === 17) {
      say('hace un respaldo')
      backups.push(await exportBackup(d.db))
    } else if (kind === 18 && chance(0.5)) {
      await restore(d)
    } else if (kind === 20) {
      await crossedSessions()
    } else if (kind === 19 && chance(0.3)) {
      if (await d.meta.get('cloudConnectedAt')) {
        say('se desconecta')
        await disconnectCloud(d.db, d.api)
      } else await connect(d)
    }
  }

  /** Tilda una de las primeras series del día, así los dos dispositivos se pisan seguido. */
  async function tickSome(d: Device, sessionId: string, dayId: string) {
    at(d)
    const items = (await d.db.routineItems.where('dayId').equals(dayId).toArray()).sort((x, y) => x.position - y.position)
    const item = pick(items.slice(0, 2))
    if (!item) return undefined
    const setNumber = 1 + int(2)
    log(`${name(d)}: tilda ${item.id.slice(0, 4)}#${setNumber} de la sesión ${sessionId.slice(0, 4)}`)
    const set = await d.sessions.logSet({
      sessionId, itemId: item.id, exerciseName: item.name, setNumber, reps: 1 + int(9), doneAt: new Date().toISOString(),
    })
    ticked.add(set.id)
    return set
  }

  /**
   * Cada uno empieza una sesión sin ver la del otro y la tildan; después se enteran de a uno. Los dos terminan
   * cerrando la más vieja por su cuenta, con las series que cada uno conoce.
   */
  async function crossedSessions(): Promise<void> {
    if (running.size > 0) return
    const [one, two] = chance(0.5) ? [a, b] : [b, a]
    for (const d of devices) if (await d.sessions.getOpen()) return
    const started: Array<{ id: string; dayId: string }> = []
    for (const d of [one, two]) {
      pass()
      at(d)
      const tree = await d.routines.getActiveTree()
      const day = tree && pick(tree.days)
      if (!tree || !day || (await d.sessions.getOpen())) return // mientras tanto pudo llegarle la del otro
      log(`${name(d)}: empieza ${day.name} sin ver la del otro`)
      const session = await d.sessions.start(tree.routine.id, day.id)
      started.push(session)
      await tickSome(d, session.id, session.dayId)
      if (d === one) {
        await sync(one, chance(0.2))
        pass()
        await tickSome(one, session.id, session.dayId) // esta el otro no la llega a ver antes de cerrar
      }
    }
    await sync(two, chance(0.2))
    await sync(one, chance(0.2))
  }

  async function connect(d: Device): Promise<void> {
    at(d)
    log(`${name(d)}: conecta → ${await connectCloud(d.db, d.api, FAKE_CODE)}`)
  }

  const running = new Set<Device>()
  async function sync(d: Device, faulty: boolean): Promise<string> {
    if (running.has(d)) return 'ocupado'
    running.add(d)
    pass()
    at(d)
    d.api.faults = faulty ? Array.from({ length: 4 }, () => (chance(0.15) ? (chance(0.5) ? 'before' : 'after') : undefined)) : []
    const midway = async (when: string) => {
      if (!faulty || !chance(0.2)) return
      const who = pick(devices)!
      log(`  (${when} del pedido de ${name(d)})`)
      if (who !== d && chance(0.5)) await sync(who, false)
      else await operate(who)
      at(d)
    }
    d.api.beforeServer = () => midway('antes de llegar al servidor')
    d.api.afterServer = () => midway('antes de recibir la respuesta')
    const outcome = await syncNow(d.db, d.api, { batchSize })
    d.api.faults = []
    d.api.beforeServer = d.api.afterServer = undefined
    running.delete(d)
    log(`${name(d)}: sincroniza → ${outcome}`)
    return outcome
  }

  /** Como en la pantalla: conectado, primero sincroniza; después reemplaza y vuelve a sincronizar. */
  async function restore(d: Device): Promise<void> {
    const backup = pick(backups)
    if (!backup || running.has(d)) return
    const connected = (await d.meta.get('cloudConnectedAt')) !== undefined
    if (connected && (await sync(d, false)) !== 'ok') return
    if (await d.sessions.getOpen()) return
    at(d)
    const kept = new Set(backup.setLogs.map(l => l.id))
    for (const id of await d.db.setLogs.toCollection().primaryKeys()) if (!kept.has(id)) removed.add(id)
    log(`${name(d)}: restaura un respaldo de ${backup.sessions.length} sesiones y ${backup.setLogs.length} series`)
    await importBackup(backup, d.db)
    if (connected) await sync(d, true)
  }

  try {
    await connect(a)
    if (chance(0.7)) await connect(b)

    const steps = 15 + int(35)
    for (let step = 0; step < steps; step++) {
      const d = pick(devices)!
      if (chance(0.25)) await sync(d, true)
      else await operate(d)
    }

    log('--- se calma: sincronizan sin cortes ---')
    for (const d of devices) if (!(await d.meta.get('cloudConnectedAt'))) await connect(d)
    const settled = async () => {
      const newest = Math.max(0, ...[...server.rows.values()].map(s => s.rev))
      for (const d of devices) {
        if ((await d.db.outbox.count()) > 0) return false
        if (Number(await d.meta.get('syncCursor')) < newest) return false
      }
      return true
    }
    let rounds = 0
    do {
      expect(++rounds, 'rondas para estabilizarse').toBeLessThanOrEqual(6)
      for (const d of devices) expect(await sync(d, false)).toBe('ok')
    } while (!(await settled()))

    const [one, two] = [await snapshot(a), await snapshot(b)]
    expect(one).toEqual(two)
    for (const table of SYNCED_TABLES) expect(one[table], table).toEqual(server.live(table))

    const setLogs = await a.db.setLogs.toArray()
    const present = new Set(setLogs.map(l => l.id))
    expect([...ticked].filter(id => !removed.has(id) && !present.has(id)), 'series tildadas que se perdieron').toEqual([])
    const sessions = await a.db.sessions.toArray()
    const sessionIds = new Set(sessions.map(s => s.id))
    expect(setLogs.filter(l => !sessionIds.has(l.sessionId)).map(l => l.id), 'series sin sesión').toEqual([])
    expect(sessions.filter(s => !s.finishedAt).length, 'sesiones abiertas').toBeLessThanOrEqual(1)
    const routines = await a.db.routines.toArray()
    if (routines.length) expect(routines.filter(r => r.isActive).length, 'rutinas activas').toBe(1)
  } catch (error) {
    throw new Error(`Semilla ${seed}\n${trace.join('\n')}\n\n${(error as Error).stack}`)
  }
}

test(`${RUNS} corridas al azar terminan con los dos dispositivos iguales`, async () => {
  ties = 0
  for (let seed = FIRST_SEED; seed < FIRST_SEED + RUNS; seed++) await run(seed)
  expect(ties, 'arreglos empatados con distinto contenido').toBeGreaterThan(0)
}, 600_000)
