import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { syncNow } from './engine'
import { createFakeServer } from './fakeServer'
import { clearDevice, connect, createDevice, snapshot, startWorkout, type Device } from './testDevices'

let server: ReturnType<typeof createFakeServer>
let iphone: Device
let computer: Device
let now = Date.parse('2026-12-26T12:00:00.000Z')
const later = () => vi.setSystemTime(new Date((now += 60_000)))

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  later()
  server = createFakeServer()
  iphone = createDevice('iphone', server)
  computer = createDevice('computer', server)
  for (const device of [iphone, computer]) {
    await clearDevice(device)
    await connect(device)
  }
})
afterEach(() => vi.useRealTimers())

const sync = async (device: Device) => {
  later()
  expect(await syncNow(device.db, device.api)).toBe('ok')
}

describe('el perfil en dos dispositivos', () => {
  test('lesiones, pesos, marcas, puntajes y la marca del RM llegan al otro, y los borrados también', async () => {
    const { session } = await startWorkout(iphone)
    await iphone.profile.addInjury('Hombro')
    const [{ id }] = await iphone.profile.injuries()
    await iphone.sessions.finish(session.id, { pains: { [id]: 4 } })
    await iphone.profile.setWeight('2026-12-20', 80)
    await iphone.profile.setMarked('Dominadas', true)
    await iphone.maxes.add({ exerciseName: 'Dominadas', weightKg: 30, source: 'manual', countsBody: true })
    await sync(iphone)
    await sync(computer)
    expect(await snapshot(computer)).toEqual(await snapshot(iphone))

    await computer.profile.removeInjury(id)
    await computer.profile.removeWeight('2026-12-20')
    await computer.profile.setMarked('Dominadas', false)
    await sync(computer)
    await sync(iphone)
    expect(await snapshot(iphone)).toEqual(await snapshot(computer))
    expect(await iphone.db.sessions.get(session.id)).not.toHaveProperty('pains')
  })

  test('el mismo día en los dos queda una sola fila: la última', async () => {
    await iphone.profile.setWeight('2026-12-20', 80)
    later()
    await computer.profile.setWeight('2026-12-20', 81)
    await sync(iphone)
    await sync(computer)
    await sync(iphone)
    expect((await iphone.profile.weights()).map((w) => w.kg)).toEqual([81])
    expect(server.live('bodyWeights')).toHaveLength(1)
  })

  test('de a una fila, el peso y la marca suben antes que el RM', async () => {
    await iphone.maxes.add({ exerciseName: 'Dominadas', weightKg: 30, source: 'manual', countsBody: true })
    later()
    await iphone.profile.setWeight('2026-12-20', 80)
    await iphone.profile.setMarked('Dominadas', true)
    const api = iphone.api
    const sent: string[] = []
    later()
    await syncNow(iphone.db, { ...api, sync: (request) => {
      sent.push(...request.changes.map((c) => c.table))
      return api.sync(request)
    } }, { batchSize: 1 })
    expect(sent).toEqual(['bodyWeights', 'bodyweightExercises', 'exerciseMaxes'])
  })
})
