import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { act, cleanup, render, renderHook, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createFakeCloud } from '../data/accounts/fakeCloud'
import { questionOpen } from '../data/accounts/turn'
import { CloudProvider } from '../data/CloudProvider'
import { db } from '../data/db'
import { sampleDraft } from '../data/testFixtures'
import { installFakeLocks } from '../test/fakeLocks'
import { repos, resetDb } from '../test/renderScreen'
import { QuestionBox } from './QuestionBox'
import { useAccountActions, type Actions, type Question } from './useAccountActions'

const account = { id: 'a1', username: 'ana', isOwner: false }
const question: Question = { kind: 'ask', account, counts: { routines: 1, sessions: 2, sets: 3 } }
const actions = (over: Partial<Actions> = {}) => ({ cloud: {}, run: vi.fn(), ...over }) as unknown as Actions

let uninstall: () => void
beforeEach(async () => {
  await resetDb()
  localStorage.clear()
  uninstall = installFakeLocks()
})
afterEach(() => {
  cleanup()
  uninstall()
})

describe('QuestionBox', () => {
  test('without onCancel it only offers the two answers', () => {
    render(<QuestionBox question={question} actions={actions()} />)
    expect(screen.getByRole('group')).toHaveAccessibleName('En este teléfono hay 1 rutina y 2 sesiones sin cuenta. ¿Son tuyas?')
    expect(screen.getAllByRole('button').map(b => b.textContent)).toEqual(['Sí, sumarlas a mi cuenta', 'No, dejarlas aparte'])
  })

  test.each([
    [{ routines: 1, sessions: 0, sets: 0, diet: true, marks: 3 }, 'En este teléfono hay 1 rutina, una dieta y 3 anotados sin calorías sin cuenta.'],
    [{ routines: 0, sessions: 0, sets: 0, diet: true }, 'En este teléfono hay una dieta sin cuenta.'],
    [{ routines: 0, sessions: 0, sets: 2, marks: 1 }, 'En este teléfono hay 1 anotado sin calorías sin cuenta.'],
  ])('what belongs to the diet is named and asked in the singular', (counts, text) => {
    render(<QuestionBox question={{ kind: 'ask', account, counts }} actions={actions()} />)
    expect(screen.getByRole('group')).toHaveAccessibleName(`${text} ¿Es tuyo?`)
    expect(screen.getAllByRole('button').map(b => b.textContent)).toEqual(['Sí, sumarlo a mi cuenta', 'No, dejarlo aparte'])
  })

  test.each([
    [{ routines: 1, sessions: 0, sets: 0, runs: 2 }, 'En este teléfono hay 1 rutina y 2 carreras sin cuenta.'],
    [{ routines: 0, sessions: 0, sets: 3, runs: 1 }, 'En este teléfono hay 1 carrera sin cuenta.'],
  ])('runs are named', (counts, text) => {
    render(<QuestionBox question={{ kind: 'ask', account, counts }} actions={actions()} />)
    expect(screen.getByRole('group')).toHaveAccessibleName(`${text} ¿Son tuyas?`)
  })

  test('with onCancel it offers "Cancelar"', async () => {
    const onCancel = vi.fn()
    const user = userEvent.setup()
    render(<QuestionBox question={question} actions={actions()} onCancel={onCancel} />)
    await user.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(onCancel).toHaveBeenCalledTimes(1)
  })

  test('while the answer is being processed, "Cancelar" stays disabled', () => {
    render(<QuestionBox question={question} actions={actions({ doing: 'answer' })} onCancel={() => {}} />)
    expect(screen.getByRole('button', { name: 'Cancelar' })).toBeDisabled()
  })
})

describe('cancel', () => {
  async function asked() {
    const cloud = createFakeCloud()
    cloud.add('ana', 'una clave larga')
    const device = cloud.device()
    const { accounts, api } = device.page()
    await repos.routines.importDraft(sampleDraft(), 'Mía')
    const view = renderHook(() => useAccountActions(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <CloudProvider db={db} api={api} accounts={accounts} reload={vi.fn()}>{children}</CloudProvider>
      ),
    })
    await act(async () => void (await view.result.current.run('enter', () => view.result.current.cloud.enter('ana', 'una clave larga'))))
    expect(view.result.current.question?.kind).toBe('ask')
    return { view, device }
  }

  test('removes the question right away and closes the server session in the background', async () => {
    const { view, device } = await asked()
    act(() => view.result.current.cancel())
    expect(view.result.current.question).toBeUndefined()
    expect(view.result.current.error).toBeUndefined()
    await waitFor(async () => expect(await questionOpen()).toBe(false))
    await waitFor(() => expect(device.requests.map(r => r.path)).toContain('/api/logout'))
  })

  test('with something in progress it does nothing', async () => {
    const { view, device } = await asked()
    let finish!: () => void
    let running!: Promise<unknown>
    act(() => {
      running = view.result.current.run('answer', () => new Promise(resolve => { finish = () => resolve({ kind: 'failed', text: 'x', asking: true }) }))
    })
    act(() => view.result.current.cancel())
    expect(view.result.current.question?.kind).toBe('ask')
    expect(device.requests.map(r => r.path)).not.toContain('/api/logout')
    await act(async () => {
      finish()
      await running
    })
    act(() => view.result.current.cancel())
    await waitFor(async () => expect(await questionOpen()).toBe(false))
  })

  test.each([
    [{ routines: 1, sessions: 2, sets: 3, profile: 1 }, '1 rutina, 2 sesiones y datos de tu perfil'],
    [{ routines: 0, sessions: 0, sets: 0, profile: 2 }, 'datos de tu perfil'],
  ])('adds the profile data to the text: %j', (counts, text) => {
    render(<QuestionBox question={{ kind: 'ask', account, counts }} actions={actions()} />)
    expect(screen.getByRole('group')).toHaveAccessibleName(`En este teléfono hay ${text} sin cuenta. ¿Son tuyas?`)
  })

})

test('lab reports are named and asked in the singular', () => {
  render(<QuestionBox question={{ kind: 'ask', account, counts: { routines: 0, sessions: 0, sets: 0, labs: 2 } }} actions={actions()} />)
  expect(screen.getByRole('group')).toHaveAccessibleName('En este teléfono hay 2 análisis sin cuenta. ¿Es tuyo?')
})
