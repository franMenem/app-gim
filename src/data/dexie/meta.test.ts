import { beforeEach, describe, expect, test } from 'vitest'
import { db } from '../db'
import { createRepos } from '../createRepos'

const { meta } = createRepos()

beforeEach(async () => {
  await db.delete()
  await db.open()
})

describe('MetaRepo', () => {
  test('get returns undefined if there is no value, set saves it and replaces it', async () => {
    expect(await meta.get('lastBackupAt')).toBeUndefined()
    await meta.set('lastBackupAt', '2026-10-20T10:00:00.000Z')
    expect(await meta.get('lastBackupAt')).toBe('2026-10-20T10:00:00.000Z')
    await meta.set('lastBackupAt', '2026-10-21T10:00:00.000Z')
    expect(await meta.get('lastBackupAt')).toBe('2026-10-21T10:00:00.000Z')
    expect(await db.meta.count()).toBe(1)
  })

  test('set with undefined deletes the key', async () => {
    await meta.set('restEndAt', '2026-10-20T10:03:00.000Z')
    await meta.set('restEndAt', undefined)
    expect(await meta.get('restEndAt')).toBeUndefined()
    expect(await db.meta.count()).toBe(0)
  })
})
