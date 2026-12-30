import { afterEach, expect, test, vi } from 'vitest'
import type { LabelResult } from '../../domain/food/labelReading'
import { ApiError } from '../sync/client'
import type { Post } from '../sync/http'
import { LabelError, readLabel } from './client'

const RESULT: LabelResult = {
  name: null, basis: 'portion', measure: 'g', portion: 30, kcal: 135, protein: null, mismatch: false,
}
const answering = (status: number, body: unknown): Post => async () =>
  ({ status, text: typeof body === 'string' ? body : JSON.stringify(body) })
const failing: Post = async () => {
  throw new ApiError('offline')
}
const failure = (post: Post) => readLabel(post, 'foto').then(() => undefined, (e: unknown) => (e as LabelError).failure)

afterEach(() => vi.restoreAllMocks())

test('manda solo la foto', async () => {
  const post = vi.fn(answering(200, RESULT))
  await expect(readLabel(post, 'abc')).resolves.toEqual(RESULT)
  expect(post.mock.calls).toEqual([['/api/food-ai/label', { image: 'abc' }]])
})

test.each([
  [422, 'unreadable', 'unreadable'],
  [429, 'month_cap', 'month_cap'],
  [503, 'unavailable', 'unavailable'],
  [403, 'not_owner', 'unavailable'],
  [401, 'no_access', 'no_access'],
  [502, 'read_failed', 'failed'],
  [422, 'invalid_photo', 'failed'],
  [500, undefined, 'failed'],
])('%i %s es %s', async (status, code, expected) => {
  expect(await failure(answering(status, { code }))).toBe(expected)
})

test('un error con HTML es failed', async () => {
  expect(await failure(answering(502, '<html>'))).toBe('failed')
})

test('corte sin señal es offline; con señal es failed', async () => {
  expect(await failure(failing)).toBe('failed')
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  expect(await failure(failing)).toBe('offline')
})

test.each([
  '<html></html>',
  { ...RESULT, basis: undefined },
  { ...RESULT, measure: 'oz' },
  { ...RESULT, kcal: '135' },
  { ...RESULT, mismatch: undefined },
  null,
])('un 200 sin la forma exacta es failed: %j', async (body) => {
  expect(await failure(answering(200, body))).toBe('failed')
})
