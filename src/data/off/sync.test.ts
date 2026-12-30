/** Un alimento cargado por código, borrado en un teléfono y vuelto a cargar en otro. */
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { syncNow } from '../sync/engine'
import { createFakeServer } from '../sync/fakeServer'
import { clearDevice, connect, createDevice, type Device } from '../sync/testDevices'

let now = Date.parse('2026-12-30T12:00:00.000Z')
const later = () => vi.setSystemTime(new Date((now += 60_000)))

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  later()
})
afterEach(() => vi.useRealTimers())

const sync = async (device: Device) => {
  later()
  expect(await syncNow(device.db, device.api)).toBe('ok')
}

test('borrar y volver a crear un ean: llega al otro teléfono', async () => {
  const server = createFakeServer()
  const a = createDevice('codigo-a', server)
  const b = createDevice('codigo-b', server)
  await clearDevice(a)
  await clearDevice(b)
  const bar = { name: 'Barrita', basis: 'hundred', kcal: 400, measure: 'g' } as const

  await a.food.saveFoodForCode(bar, '96385074')
  await connect(a)
  await connect(b)
  await sync(b)
  expect(await b.food.customFood('ean:96385074')).toMatchObject({ kcal: 400 })

  later()
  await b.food.removeCustomFood('ean:96385074')
  await sync(b)
  await sync(a)
  expect(await a.food.customFood('ean:96385074')).toBeUndefined()

  later()
  await a.food.saveFoodForCode({ ...bar, kcal: 500 }, '96385074')
  await sync(a)
  await sync(b)
  expect(await b.food.customFood('ean:96385074')).toMatchObject({ kcal: 500 })
})
