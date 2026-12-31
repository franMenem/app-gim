import type { ReactElement } from 'react'
import { render } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { db } from '../data/db'
import { createRepos } from '../data/createRepos'
import { ReposProvider } from '../data/ReposProvider'
import { sampleDraft } from '../data/testFixtures'
import type { Routine, RoutineTree } from '../domain/types'

export const repos = createRepos()

/** Base limpia para cada prueba. */
export async function resetDb(): Promise<void> {
  await db.delete()
  await db.open()
}

function LocationProbe() {
  const { pathname } = useLocation()
  return <div data-testid="location">{pathname}</div>
}

/**
 * Monta pantallas con rutas reales sobre una MemoryRouter. `routes` mapea ruta → elemento; las rutas que
 * no se pasan quedan con un marcador vacío para poder comprobar a dónde se navegó con `currentPath()`.
 */
export function renderScreen(initialPath: string, routes: Record<string, ReactElement>) {
  const user = userEvent.setup()
  const view = render(
    <ReposProvider repos={repos}>
      <MemoryRouter useTransitions={false} initialEntries={[initialPath]}>
        <Routes>
          {Object.entries(routes).map(([path, element]) => <Route key={path} path={path} element={element} />)}
          <Route path="*" element={<div>Otra pantalla</div>} />
        </Routes>
        <LocationProbe />
      </MemoryRouter>
    </ReposProvider>,
  )
  const currentPath = () => view.getByTestId('location').textContent
  return { user, currentPath, ...view }
}

/** Importa la rutina de ejemplo (queda activa) y devuelve su árbol. */
export async function seedRoutine(): Promise<{ routine: Routine; tree: RoutineTree }> {
  const routine = await repos.routines.importDraft(sampleDraft(), 'Rutina 5 días')
  return { routine, tree: (await repos.routines.getTree(routine.id))! }
}
