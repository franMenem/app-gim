import { beforeEach, describe, expect, test } from 'vitest'
import { screen } from '@testing-library/react'
import mainBackup from '../domain/fixtures/respaldo-main.json'
import { exportBackup } from '../data/backupService'
import { CloudProvider } from '../data/CloudProvider'
import { db } from '../data/db'
import { createFakeServer } from '../data/sync/fakeServer'
import { renderScreen, repos, resetDb, seedRoutine } from '../test/renderScreen'
import { BackupPanel } from './BackupPanel'

beforeEach(resetDb)

const eat = () =>
  repos.food.addEntry({ foodId: 'arroz', name: 'Arroz', grams: 100, kcalPer100: 130, measure: 'g', day: '2026-12-28', meal: 'lunch' })
const file = (backup: unknown) => new File([JSON.stringify(backup)], 'respaldo.json', { type: 'application/json' })

const KEPT = 'Lo que anotaste en Comida queda como está.'
const ALL = 'Al restaurarlo se reemplazan los datos en todos tus dispositivos. No se mezclan.'
const REST = 'Se reemplazan los demás datos en todos tus dispositivos.'

/** Elige el archivo y espera la confirmación, con lo que hay en el teléfono ya contado. */
async function choose(backup: unknown) {
  const view = renderScreen('/cuenta', {
    '/cuenta': <CloudProvider api={createFakeServer().api()}><BackupPanel blocked={false} /></CloudProvider>,
  })
  await view.user.upload(screen.getByLabelText('Archivo de respaldo'), file(backup))
  await screen.findByText(/^Hoy tenés en el teléfono/)
  return view
}

describe('BackupPanel y la comida', () => {
  test('un respaldo de antes de la comida avisa que queda como está y no la cuenta', async () => {
    await eat()
    const { user } = await choose(mainBackup)

    expect(screen.getByText('El respaldo tiene 1 rutina, 2 sesiones y 2 series.')).toBeInTheDocument()
    expect(screen.getByText('Hoy tenés en el teléfono 0 rutinas, 0 sesiones y 0 series.')).toBeInTheDocument()
    expect(screen.getByText(KEPT)).toBeInTheDocument()
    expect(screen.getByText(REST)).toBeInTheDocument()
    expect(screen.queryByText(ALL)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Reemplazar todos mis datos' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Reemplazar los demás datos' }))
    expect(await screen.findByText('Listo: se restauraron tus datos.')).toBeInTheDocument()
    expect(await db.foodEntries.count()).toBe(1)
  })

  test('con comida en el respaldo suma las anotaciones a las dos cuentas', async () => {
    await seedRoutine()
    await eat()
    await eat()
    const backup = await exportBackup()
    await eat()
    await choose(backup)

    expect(screen.getByText('El respaldo tiene 1 rutina, 0 sesiones, 0 series y 2 comidas anotadas.')).toBeInTheDocument()
    expect(screen.getByText('Hoy tenés en el teléfono 1 rutina, 0 sesiones, 0 series y 3 comidas anotadas.')).toBeInTheDocument()
    expect(screen.getByText(ALL)).toBeInTheDocument()
    expect(screen.queryByText(KEPT)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Reemplazar todos mis datos' })).toBeInTheDocument()
  })

  test('con la lista vacía y comida en el teléfono, dice que el respaldo no tiene ninguna', async () => {
    const backup = await exportBackup()
    await eat()
    await choose(backup)

    expect(screen.getByText('El respaldo tiene 0 rutinas, 0 sesiones, 0 series y 0 comidas anotadas.')).toBeInTheDocument()
    expect(screen.getByText('Hoy tenés en el teléfono 0 rutinas, 0 sesiones, 0 series y 1 comida anotada.')).toBeInTheDocument()
  })

  test('sin comida en ningún lado no la nombra', async () => {
    await choose(await exportBackup())

    expect(screen.getByText('El respaldo tiene 0 rutinas, 0 sesiones y 0 series.')).toBeInTheDocument()
    expect(screen.getByText('Hoy tenés en el teléfono 0 rutinas, 0 sesiones y 0 series.')).toBeInTheDocument()
    expect(screen.queryByText(KEPT)).not.toBeInTheDocument()
  })

  test('las anotaciones van con punto de miles', async () => {
    const entry = await eat()
    await db.foodEntries.bulkAdd(Array.from({ length: 1199 }, (_, i) => ({ ...entry, id: `e${i}` })))
    await choose(await exportBackup())

    expect(screen.getByText(/^El respaldo tiene .* y 1\.200 comidas anotadas\.$/)).toBeInTheDocument()
  })
})
