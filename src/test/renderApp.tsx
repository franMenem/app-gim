import { act, render } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation, useNavigate, type MemoryRouterProps, type NavigateFunction } from 'react-router-dom'
import { App } from '../app/App'
import { CloudProvider } from '../data/CloudProvider'
import { ReposProvider } from '../data/ReposProvider'

const account = { id: 'a1', username: 'ana', isOwner: false }

/** The whole app on a MemoryRouter, to test what depends on history. */
export function renderApp(path: NonNullable<MemoryRouterProps['initialEntries']>[number], cloud: Omit<Parameters<typeof CloudProvider>[0], 'children'> = {}) {
  const router: { location: string; navigate: NavigateFunction } = { location: '', navigate: () => {} }
  function Probe() {
    router.navigate = useNavigate()
    const { pathname, search } = useLocation()
    router.location = pathname + search
    return null
  }
  const user = userEvent.setup()
  const view = render(
    <CloudProvider account={account} {...cloud}>
      <ReposProvider>
        <MemoryRouter useTransitions={false} initialEntries={[path]}>
          <App />
          <Probe />
        </MemoryRouter>
      </ReposProvider>
    </CloudProvider>,
  )
  return {
    user,
    ...view,
    location: () => router.location,
    go: (to: string) => act(() => void router.navigate(to)),
    /** The phone's back gesture. */
    back: () => act(() => void router.navigate(-1)),
    forward: () => act(() => void router.navigate(1)),
  }
}
