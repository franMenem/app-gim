import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { screen, within } from '@testing-library/react'
import { Routine } from './Routine'
import { repos, renderScreen, resetDb, seedRoutine } from '../../test/renderScreen'
import type { RoutineTree } from '../../domain/types'

let tree: RoutineTree
const scrolled: string[] = []

function renderRoutine() {
  return renderScreen('/rutina', { '/rutina': <Routine />, '/rutinas': <div>Pantalla de rutinas</div> })
}

beforeEach(async () => {
  await resetDb()
  ;({ tree } = await seedRoutine())
  scrolled.length = 0
  // jsdom no hace scroll: se anota a qué elemento se le pidió
  Element.prototype.scrollIntoView = vi.fn(function (this: Element) { scrolled.push(this.id) })
})

afterEach(() => {
  Reflect.deleteProperty(Element.prototype, 'scrollIntoView')
})

describe('rutina completa', () => {
  test('lista todos los días con sus ejercicios y el acceso rápido lleva a cada día', async () => {
    const { user } = renderRoutine()
    expect(await screen.findByRole('heading', { name: 'Rutina completa' })).toBeInTheDocument()
    expect(screen.getByText('2 días · 5 ejercicios')).toBeInTheDocument()

    const monday = screen.getByRole('region', { name: 'Lunes · Gym A' })
    expect(within(monday).getByRole('heading', { name: 'Fuerza' })).toBeInTheDocument()
    expect(within(monday).getByRole('heading', { name: 'Accesorios' })).toBeInTheDocument()
    expect(within(monday).getByText('Back Squat')).toBeInTheDocument()
    expect(within(monday).getByText('4 × 5')).toBeInTheDocument()
    expect(within(monday).getByText('75 kg')).toBeInTheDocument() // la carga objetivo
    expect(within(monday).getByText('3 × 8-10')).toBeInTheDocument()
    const tuesday = screen.getByRole('region', { name: 'Martes' })
    expect(within(tuesday).getByText('Press Banca')).toBeInTheDocument()
    expect(within(tuesday).getByText('3 × 30 seg')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'MAR' }))
    expect(scrolled).toEqual([`dia-${tree.days[1].id}`])
    await user.click(screen.getByRole('button', { name: 'LUN' }))
    expect(scrolled).toEqual([`dia-${tree.days[1].id}`, `dia-${tree.days[0].id}`])
    expect(screen.getByRole('button', { name: 'LUN' })).toHaveAttribute('aria-current', 'true')
    expect(screen.getByRole('button', { name: 'MAR' })).not.toHaveAttribute('aria-current')
  })

  test('el segundo ejercicio de cada par se muestra sangrado como transferencia', async () => {
    renderRoutine()
    const monday = await screen.findByRole('region', { name: 'Lunes · Gym A' })
    const first = within(monday).getByText('Back Squat').closest('li')!
    const second = within(monday).getByText('Box Jump').closest('li')!
    const loose = within(monday).getByText('Press Militar').closest('li')!

    expect(within(first).getByText('A1')).toBeInTheDocument()
    expect(within(second).getByText('A2')).toBeInTheDocument()
    expect(second).toHaveAttribute('data-transfer', 'true')
    expect(second).toHaveClass('pl-4', 'text-powersoft')
    expect(within(second).getByText('4 × 3')).toHaveClass('text-power')
    expect(first).not.toHaveAttribute('data-transfer')
    expect(loose).not.toHaveAttribute('data-transfer')
    expect(loose).not.toHaveClass('pl-4')
  })

  test('muestra la semana del plan si la rutina tiene duración', async () => {
    await repos.routines.setDuration(tree.routine.id, 6)
    renderRoutine()
    expect(await screen.findByText('2 días · 5 ejercicios · semana 1 de 6')).toBeInTheDocument()
  })

  test('sin rutina activa muestra el mismo mensaje que Inicio', async () => {
    await resetDb()
    renderRoutine()
    expect(await screen.findByRole('heading', { name: 'Todavía no tenés una rutina' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Importar una rutina' })).toHaveAttribute('href', '/rutinas')
  })

  test('mientras carga no muestra ni la rutina ni el mensaje de vacío', () => {
    renderRoutine()
    expect(screen.getByText('Cargando…')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Todavía no tenés una rutina' })).not.toBeInTheDocument()
  })
})
