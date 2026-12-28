import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { markUpdatePending, PENDING_UPDATE_KEY, setUpdateApplier } from '../lib/pwa'
import { createRepos } from './createRepos'
import { db } from './db'
import { ReposProvider } from './ReposProvider'
import { usePendingUpdate } from './usePendingUpdate'

const repos = createRepos()
const apply = vi.fn()

beforeEach(async () => {
  await db.delete()
  await db.open()
  apply.mockReset().mockResolvedValue(undefined)
  setUpdateApplier(apply)
})
afterEach(() => {
  cleanup()
  setUpdateApplier(undefined)
  vi.restoreAllMocks()
})

const wait = () => act(() => new Promise<void>(resolve => setTimeout(resolve, 50)))
const render = (ready: boolean | undefined, repeat = false) =>
  renderHook((props: { ready: boolean | undefined }) => usePendingUpdate(props.ready, { repeat }), {
    initialProps: { ready },
    wrapper: ({ children }: { children: ReactNode }) => <ReposProvider repos={repos}>{children}</ReposProvider>,
  })
const mark = () => act(async () => void markUpdatePending(repos.meta))

describe('usePendingUpdate', () => {
  test('sin repeat mira una sola vez: espera a saber si se puede y después no vuelve a aplicar', async () => {
    await mark()
    const view = render(undefined)
    await wait()
    expect(apply).not.toHaveBeenCalled()
    view.rerender({ ready: true })
    await waitFor(() => expect(apply).toHaveBeenCalledTimes(1))
    await mark()
    await wait()
    expect(apply).toHaveBeenCalledTimes(1)
  })

  test('sin repeat, si al mirar no se podía no insiste', async () => {
    await mark()
    const view = render(false)
    await wait()
    view.rerender({ ready: true })
    await wait()
    expect(apply).not.toHaveBeenCalled()
  })

  test('con repeat la aplica cada vez que aparece la marca', async () => {
    await mark()
    render(true, true)
    await waitFor(() => expect(apply).toHaveBeenCalledTimes(1))
    await waitFor(async () => expect(await repos.meta.get(PENDING_UPDATE_KEY)).toBeUndefined())
    await wait()
    await mark()
    await waitFor(() => expect(apply).toHaveBeenCalledTimes(2))
  })

  test('con repeat nunca la aplica si no se puede', async () => {
    const view = render(false, true)
    await mark()
    await wait()
    expect(apply).not.toHaveBeenCalled()
    view.rerender({ ready: true })
    await waitFor(() => expect(apply).toHaveBeenCalledTimes(1))
  })

  test('si la base no se puede leer, no aplica ni rompe', async () => {
    vi.spyOn(repos.meta, 'get').mockRejectedValue(new Error('rota'))
    render(true, true)
    await wait()
    expect(apply).not.toHaveBeenCalled()
  })

  test('con repeat espera a que la página esté a la vista', async () => {
    const state = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    await mark()
    render(true, true)
    await wait()
    expect(apply).not.toHaveBeenCalled()
    state.mockReturnValue('visible')
    act(() => void document.dispatchEvent(new Event('visibilitychange')))
    await waitFor(() => expect(apply).toHaveBeenCalledTimes(1))
  })
})
