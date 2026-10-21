import { remainingSeconds, restEndAt, shiftEnd } from './timer'

test('restEndAt suma los segundos a ahora y devuelve ISO', () => {
  expect(restEndAt(new Date('2026-10-20T10:00:00.000Z'), 90)).toBe('2026-10-20T10:01:30.000Z')
})

test('remainingSeconds: faltan 1:47 aunque la app haya estado en segundo plano', () => {
  expect(remainingSeconds('2026-10-20T10:03:00.000Z', new Date('2026-10-20T10:01:13.200Z'))).toBe(107)
})

test('remainingSeconds redondea hacia arriba y nunca baja de 0', () => {
  expect(remainingSeconds('2026-10-20T10:00:10.000Z', new Date('2026-10-20T10:00:09.001Z'))).toBe(1)
  expect(remainingSeconds('2026-10-20T10:00:10.000Z', new Date('2026-10-20T10:00:10.000Z'))).toBe(0)
  expect(remainingSeconds('2026-10-20T10:00:10.000Z', new Date('2026-10-20T10:05:00.000Z'))).toBe(0)
})

test('shiftEnd: +15 s y −15 s mueven el fin', () => {
  const now = new Date('2026-10-20T10:00:00.000Z')
  expect(shiftEnd('2026-10-20T10:01:00.000Z', 15, now)).toBe('2026-10-20T10:01:15.000Z')
  expect(shiftEnd('2026-10-20T10:01:00.000Z', -15, now)).toBe('2026-10-20T10:00:45.000Z')
})

test('shiftEnd: −15 s nunca deja el fin antes de ahora', () => {
  const now = new Date('2026-10-20T10:00:00.000Z')
  expect(shiftEnd('2026-10-20T10:00:05.000Z', -15, now)).toBe('2026-10-20T10:00:00.000Z')
  expect(remainingSeconds(shiftEnd('2026-10-20T10:00:05.000Z', -15, now), now)).toBe(0)
})
