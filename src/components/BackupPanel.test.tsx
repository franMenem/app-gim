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
const ALL = 'Al restaurarlo se reemplazan los datos, también los avisos y lo tomado, en todos tus dispositivos. No se mezclan.'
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

describe('BackupPanel y los respaldos de cada época', () => {
  const NO_MAXES = 'Este respaldo no trae RM: los de este dispositivo se conservan.'
  const NO_REMINDERS = 'Los avisos y lo tomado quedan como están.'
  const NOW = 'Hoy tenés en el teléfono 1 rutina, 0 sesiones y 0 series.'

  /** Un teléfono con algo de cada cosa y su respaldo completo. */
  async function everything() {
    await seedRoutine()
    await repos.maxes.add({ exerciseName: 'Remo', weightKg: 40, source: 'manual' })
    await repos.reminders.create({ name: 'Creatina', timeOfDay: '09:00', days: [1] })
    await eat()
    return exportBackup()
  }
  const shown = (text: string) => screen.queryByText(text) !== null

  test('sin RM, sin avisos y sin comida: dice que las tres quedan, y quedan', async () => {
    const { exerciseMaxes: _m, reminders: _r, reminderLogs: _l, foodEntries: _e, customFoods: _c, calorieGoals: _g, ...old } = await everything()
    const { user } = await choose(old)
    expect(screen.getByText('El respaldo tiene 1 rutina, 0 sesiones y 0 series.')).toBeInTheDocument()
    expect([NO_MAXES, NO_REMINDERS, KEPT, REST, NOW].map(shown)).toEqual([true, true, true, true, true])

    await user.click(screen.getByRole('button', { name: 'Reemplazar los demás datos' }))
    expect(await screen.findByText('Listo: se restauraron tus datos.')).toBeInTheDocument()
    expect([await db.exerciseMaxes.count(), await db.reminders.count(), await db.foodEntries.count()]).toEqual([1, 1, 1])
  })

  test('con RM, sin avisos y sin comida', async () => {
    const { reminders: _r, reminderLogs: _l, foodEntries: _e, customFoods: _c, calorieGoals: _g, ...old } = await everything()
    await choose(old)
    expect(screen.getByText('El respaldo tiene 1 rutina, 0 sesiones, 0 series y 1 RM.')).toBeInTheDocument()
    expect([NO_MAXES, NO_REMINDERS, KEPT, REST, NOW].map(shown)).toEqual([false, true, true, true, true])
  })

  test('con RM y avisos, sin comida: los avisos se nombran entre lo que se reemplaza', async () => {
    const { foodEntries: _e, customFoods: _c, calorieGoals: _g, ...old } = await everything()
    await choose(old)
    expect([NO_MAXES, NO_REMINDERS, KEPT, REST].map(shown)).toEqual([false, false, true, false])
    expect(screen.getByText('Se reemplazan los demás datos, también los avisos y lo tomado, en todos tus dispositivos.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Reemplazar los demás datos' })).toBeInTheDocument()
  })

  test('con todo: no queda nada como está', async () => {
    await choose(await everything())
    expect(screen.getByText('El respaldo tiene 1 rutina, 0 sesiones, 0 series, 1 RM y 1 comida anotada.')).toBeInTheDocument()
    expect([NO_MAXES, NO_REMINDERS, KEPT, REST, ALL].map(shown)).toEqual([false, false, false, false, true])
    expect(screen.getByRole('button', { name: 'Reemplazar todos mis datos' })).toBeInTheDocument()
  })
})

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

describe('BackupPanel y la dieta', () => {
  const KEPT_DIET = 'Tu dieta y lo anotado sin calorías quedan como están.'
  async function withDiet() {
    await seedRoutine()
    await repos.diet.addItems('new', 'lunch', 'new', [{ id: 'x', name: 'Fruta' }])
    return exportBackup()
  }

  test('un respaldo anterior a la dieta no la toca, y lo dice', async () => {
    const { dietDays: _d, dietNotes: _n, foodMarks: _m, ...old } = await withDiet()
    const { user } = await choose(old)
    expect(screen.getByText(KEPT_DIET)).toBeInTheDocument()
    expect(screen.getByText('Se reemplazan los demás datos, también los avisos y lo tomado, en todos tus dispositivos.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Reemplazar los demás datos' }))
    expect(await screen.findByText('Listo: se restauraron tus datos.')).toBeInTheDocument()
    expect(await db.dietDays.count()).toBe(1)
  })

  test('si el archivo la trae, la nombra entre lo que se reemplaza', async () => {
    await choose(await withDiet())
    expect(screen.queryByText(KEPT_DIET)).toBeNull()
    expect(screen.getByText('Al restaurarlo se reemplazan los datos, también los avisos, lo tomado, tu dieta y lo anotado sin calorías, en todos tus dispositivos. No se mezclan.')).toBeInTheDocument()
  })
})

describe('BackupPanel y las carreras', () => {
  const KEPT_RUNS = 'Las carreras quedan como están.'
  async function withRuns() {
    await repos.runs.save({ day: '2026-12-28', name: 'Rodaje', distanceMeters: 1000 })
    return exportBackup()
  }

  test('un respaldo anterior no las toca, y lo dice', async () => {
    const { runs: _r, ...old } = await withRuns()
    const { user } = await choose(old)
    expect(screen.getByText(KEPT_RUNS)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Reemplazar los demás datos' }))
    await screen.findByRole('status')
    expect(await db.runs.count()).toBe(1)
  })

  test('cuenta las del respaldo y las del teléfono', async () => {
    await choose(await withRuns())
    expect(screen.getByText(/El respaldo tiene .* y 1 carrera\./)).toBeInTheDocument()
    expect(screen.getByText(/Hoy tenés en el teléfono .* y 1 carrera\./)).toBeInTheDocument()
    expect(screen.queryByText(KEPT_RUNS)).not.toBeInTheDocument()
  })
})
