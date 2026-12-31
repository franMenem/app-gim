import { beforeEach, describe, expect, test } from 'vitest'
import { screen } from '@testing-library/react'
import mainBackup from '../domain/fixtures/main-backup.json'
import { exportBackup } from '../data/backupService'
import { CloudProvider } from '../data/CloudProvider'
import { db } from '../data/db'
import { createFakeServer } from '../data/sync/fakeServer'
import { renderScreen, repos, resetDb, seedRoutine } from '../test/renderScreen'
import { labData } from '../data/labs/testLabs'
import { BackupPanel } from './BackupPanel'

beforeEach(resetDb)

const eat = () =>
  repos.food.addEntry({ foodId: 'arroz', name: 'Arroz', grams: 100, kcalPer100: 130, measure: 'g', day: '2026-12-28', meal: 'lunch' })
const file = (backup: unknown) => new File([JSON.stringify(backup)], 'respaldo.json', { type: 'application/json' })

const KEPT = 'Lo que anotaste en Comida queda como está.'
const ALL = 'Al restaurarlo se reemplazan los datos, también los avisos y lo tomado, en todos tus dispositivos. No se mezclan.'
const REST = 'Se reemplazan los demás datos en todos tus dispositivos.'

/** Chooses the file and waits for the confirmation, with what is on the phone already counted. */
async function choose(backup: unknown) {
  const view = renderScreen('/cuenta', {
    '/cuenta': <CloudProvider api={createFakeServer().api()}><BackupPanel blocked={false} /></CloudProvider>,
  })
  await view.user.upload(screen.getByLabelText('Archivo de respaldo'), file(backup))
  await screen.findByText(/^Hoy tenés en el teléfono/)
  return view
}

describe('BackupPanel and backups from each era', () => {
  const NO_MAXES = 'Este respaldo no trae RM: los de este dispositivo se conservan.'
  const NO_REMINDERS = 'Los avisos y lo tomado quedan como están.'
  const NOW = 'Hoy tenés en el teléfono 1 rutina, 0 sesiones y 0 series.'

  /** A phone with something of each thing and its full backup. */
  async function everything() {
    await seedRoutine()
    await repos.maxes.add({ exerciseName: 'Remo', weightKg: 40, source: 'manual' })
    await repos.reminders.create({ name: 'Creatina', timeOfDay: '09:00', days: [1] })
    await eat()
    return exportBackup()
  }
  const shown = (text: string) => screen.queryByText(text) !== null

  test('without 1RMs, reminders or food: it says all three stay, and they do', async () => {
    const { exerciseMaxes: _m, reminders: _r, reminderLogs: _l, foodEntries: _e, customFoods: _c, calorieGoals: _g, ...old } = await everything()
    const { user } = await choose(old)
    expect(screen.getByText('El respaldo tiene 1 rutina, 0 sesiones y 0 series.')).toBeInTheDocument()
    expect([NO_MAXES, NO_REMINDERS, KEPT, REST, NOW].map(shown)).toEqual([true, true, true, true, true])

    await user.click(screen.getByRole('button', { name: 'Reemplazar los demás datos' }))
    expect(await screen.findByText('Listo: se restauraron tus datos.')).toBeInTheDocument()
    expect([await db.exerciseMaxes.count(), await db.reminders.count(), await db.foodEntries.count()]).toEqual([1, 1, 1])
  })

  test('with 1RMs, without reminders or food', async () => {
    const { reminders: _r, reminderLogs: _l, foodEntries: _e, customFoods: _c, calorieGoals: _g, ...old } = await everything()
    await choose(old)
    expect(screen.getByText('El respaldo tiene 1 rutina, 0 sesiones, 0 series y 1 RM.')).toBeInTheDocument()
    expect([NO_MAXES, NO_REMINDERS, KEPT, REST, NOW].map(shown)).toEqual([false, true, true, true, true])
  })

  test('with 1RMs and reminders, without food: reminders are named among what is replaced', async () => {
    const { foodEntries: _e, customFoods: _c, calorieGoals: _g, ...old } = await everything()
    await choose(old)
    expect([NO_MAXES, NO_REMINDERS, KEPT, REST].map(shown)).toEqual([false, false, true, false])
    expect(screen.getByText('Se reemplazan los demás datos, también los avisos y lo tomado, en todos tus dispositivos.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Reemplazar los demás datos' })).toBeInTheDocument()
  })

  test('with everything: nothing stays as it is', async () => {
    await choose(await everything())
    expect(screen.getByText('El respaldo tiene 1 rutina, 0 sesiones, 0 series, 1 RM y 1 comida anotada.')).toBeInTheDocument()
    expect([NO_MAXES, NO_REMINDERS, KEPT, REST, ALL].map(shown)).toEqual([false, false, false, false, true])
    expect(screen.getByRole('button', { name: 'Reemplazar todos mis datos' })).toBeInTheDocument()
  })
})

describe('BackupPanel and food', () => {
  test('a backup from before food says it stays as it is and does not count it', async () => {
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

  test('with food in the backup it adds the entries to both counts', async () => {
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

  test('with an empty list and food on the phone, it says the backup has none', async () => {
    const backup = await exportBackup()
    await eat()
    await choose(backup)

    expect(screen.getByText('El respaldo tiene 0 rutinas, 0 sesiones, 0 series y 0 comidas anotadas.')).toBeInTheDocument()
    expect(screen.getByText('Hoy tenés en el teléfono 0 rutinas, 0 sesiones, 0 series y 1 comida anotada.')).toBeInTheDocument()
  })

  test('with no food anywhere it does not name it', async () => {
    await choose(await exportBackup())

    expect(screen.getByText('El respaldo tiene 0 rutinas, 0 sesiones y 0 series.')).toBeInTheDocument()
    expect(screen.getByText('Hoy tenés en el teléfono 0 rutinas, 0 sesiones y 0 series.')).toBeInTheDocument()
    expect(screen.queryByText(KEPT)).not.toBeInTheDocument()
  })

  test('entry counts use a dot as thousands separator', async () => {
    const entry = await eat()
    await db.foodEntries.bulkAdd(Array.from({ length: 1199 }, (_, i) => ({ ...entry, id: `e${i}` })))
    await choose(await exportBackup())

    expect(screen.getByText(/^El respaldo tiene .* y 1\.200 comidas anotadas\.$/)).toBeInTheDocument()
  })
})

describe('BackupPanel and water', () => {
  const drink = () => repos.water.add('2026-10-19', 250)
  const WATER_KEPT = 'El agua anotada queda como está.'

  test('a backup from before water, with water on the phone: says it stays, and it does', async () => {
    await drink()
    const { waterLogs: _w, waterGoals: _o, ...old } = await exportBackup()
    const { user } = await choose(old)

    expect(await screen.findByText(WATER_KEPT)).toBeInTheDocument()
    expect(screen.getByText('Se reemplazan los demás datos, también los avisos y lo tomado, en todos tus dispositivos.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Reemplazar los demás datos' }))
    await screen.findByText('Listo: se restauraron tus datos.')
    expect(await db.waterLogs.count()).toBe(1)
  })

  test('with water in the backup, the sentence names it and does not say it stays', async () => {
    await drink()
    await choose(await exportBackup())

    expect(await screen.findByText(/también los avisos, lo tomado y el agua, en todos tus dispositivos/)).toBeInTheDocument()
    expect(screen.queryByText(WATER_KEPT)).not.toBeInTheDocument()
  })

  test('with no water anywhere it does not name it', async () => {
    await choose(await exportBackup())

    expect(await screen.findByText(ALL)).toBeInTheDocument()
    expect(screen.queryByText(WATER_KEPT)).not.toBeInTheDocument()
  })
})

describe('BackupPanel with reminders, supplement stock and water at once', () => {
  const STOCK = 'Después revisá las cantidades de tus suplementos.'
  const WATER_KEPT = 'El agua anotada queda como está.'
  const addAll = async () => {
    const stock = { unit: 'g', dose: 5, warnDays: 3, count: 300 }
    await repos.reminders.create({ name: 'Zinc', timeOfDay: '09:00', days: [1], stock })
    await repos.water.add('2026-10-19', 250)
  }

  test('with the tables in the file it names reminders and water and asks to check the amounts', async () => {
    await addAll()
    await choose(await exportBackup())

    expect(await screen.findByText(/también los avisos, lo tomado y el agua, en todos tus dispositivos/)).toBeInTheDocument()
    expect(screen.getByText(STOCK)).toBeInTheDocument()
    expect(screen.queryByText(WATER_KEPT)).not.toBeInTheDocument()
  })

  test('without the tables in the file it says what stays, and reminders, stock and water remain', async () => {
    await addAll()
    const { reminders: _r, reminderLogs: _l, reminderPlans: _p, stockEvents: _s, waterLogs: _w, waterGoals: _g, ...old } = await exportBackup()
    const { user } = await choose(old)

    expect(await screen.findByText('Los avisos y lo tomado quedan como están.')).toBeInTheDocument()
    expect(screen.getByText(WATER_KEPT)).toBeInTheDocument()
    expect(screen.getByText(STOCK)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Reemplazar los demás datos' }))
    await screen.findByText('Listo: se restauraron tus datos.')
    expect([await db.reminders.count(), await db.reminderPlans.count(), await db.stockEvents.count(), await db.waterLogs.count()]).toEqual([1, 1, 1, 1])
  })
})

describe('BackupPanel and the water goal with nothing logged', () => {
  const named = /, lo tomado y el agua, en todos tus dispositivos/

  test('a backup with empty tables names water: the goal here goes away', async () => {
    const empty = await exportBackup()
    await repos.water.saveSettings('2026-10-19', { goal: 2000 })
    await choose(empty)

    expect(await screen.findByText(named)).toBeInTheDocument()
  })

  test('and so does one that brings only the goal', async () => {
    await repos.water.saveSettings('2026-10-19', { sizes: { glassMl: 300, bottleMl: 750 } })
    const backup = await exportBackup()
    await db.waterGoals.clear()
    await choose(backup)

    expect(await screen.findByText(named)).toBeInTheDocument()
  })
})

describe('BackupPanel and the diet', () => {
  const KEPT_DIET = 'Tu dieta y lo anotado sin calorías quedan como están.'
  async function withDiet() {
    await seedRoutine()
    await repos.diet.addItems('new', 'lunch', 'new', [{ id: 'x', name: 'Fruta' }])
    return exportBackup()
  }

  test('a backup older than the diet does not touch it, and says so', async () => {
    const { dietDays: _d, dietNotes: _n, foodMarks: _m, ...old } = await withDiet()
    const { user } = await choose(old)
    expect(screen.getByText(KEPT_DIET)).toBeInTheDocument()
    expect(screen.getByText('Se reemplazan los demás datos, también los avisos y lo tomado, en todos tus dispositivos.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Reemplazar los demás datos' }))
    expect(await screen.findByText('Listo: se restauraron tus datos.')).toBeInTheDocument()
    expect(await db.dietDays.count()).toBe(1)
  })

  test('if the file has it, it is named among what is replaced', async () => {
    await choose(await withDiet())
    expect(screen.queryByText(KEPT_DIET)).toBeNull()
    expect(screen.getByText('Al restaurarlo se reemplazan los datos, también los avisos, lo tomado, tu dieta y lo anotado sin calorías, en todos tus dispositivos. No se mezclan.')).toBeInTheDocument()
  })
})

describe('BackupPanel and runs', () => {
  const KEPT_RUNS = 'Las carreras quedan como están.'
  async function withRuns() {
    await repos.runs.save({ day: '2026-12-28', name: 'Rodaje', distanceMeters: 1000 })
    return exportBackup()
  }

  test('an older backup does not touch them, and says so', async () => {
    const { runs: _r, ...old } = await withRuns()
    const { user } = await choose(old)
    expect(screen.getByText(KEPT_RUNS)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Reemplazar los demás datos' }))
    await screen.findByRole('status')
    expect(await db.runs.count()).toBe(1)
  })

  test('counts those in the backup and those on the phone', async () => {
    await choose(await withRuns())
    expect(screen.getByText(/El respaldo tiene .* y 1 carrera\./)).toBeInTheDocument()
    expect(screen.getByText(/Hoy tenés en el teléfono .* y 1 carrera\./)).toBeInTheDocument()
    expect(screen.queryByText(KEPT_RUNS)).not.toBeInTheDocument()
  })
})

describe('BackupPanel with everything at once: reminders, stock, water, diet and runs', () => {
  const addAll = async () => {
    await seedRoutine()
    await repos.reminders.create({ name: 'Zinc', timeOfDay: '09:00', days: [1], stock: { unit: 'g', dose: 5, warnDays: 3, count: 300 } })
    await repos.water.add('2026-10-19', 250)
    await repos.diet.addItems('new', 'lunch', 'new', [{ id: 'x', name: 'Fruta' }])
    await repos.runs.save({ day: '2026-12-28', name: 'Rodaje', distanceMeters: 1000 })
  }
  const counts = () => Promise.all([db.reminders, db.reminderPlans, db.stockEvents, db.waterLogs, db.dietDays, db.runs].map((t) => t.count()))

  test('with the tables in the file it names what is replaced and counts the runs', async () => {
    await addAll()
    await choose(await exportBackup())

    expect(screen.getByText('Al restaurarlo se reemplazan los datos, también los avisos, lo tomado, el agua, tu dieta y lo anotado sin calorías, en todos tus dispositivos. No se mezclan.')).toBeInTheDocument()
    expect(screen.getByText(/El respaldo tiene .* y 1 carrera\./)).toBeInTheDocument()
    expect(screen.queryByText(/quedan? como (está|están)\./)).not.toBeInTheDocument()
  })

  test('without the tables in the file it says what stays, and it does', async () => {
    await addAll()
    const {
      reminders: _r, reminderLogs: _l, reminderPlans: _p, stockEvents: _s, waterLogs: _w, waterGoals: _g,
      dietDays: _d, dietNotes: _n, foodMarks: _m, runs: _c, ...old
    } = await exportBackup()
    const { user } = await choose(old)

    for (const kept of ['Los avisos y lo tomado quedan como están.', 'El agua anotada queda como está.', 'Tu dieta y lo anotado sin calorías quedan como están.', 'Las carreras quedan como están.']) {
      expect(screen.getByText(kept)).toBeInTheDocument()
    }
    expect(screen.getByText('Se reemplazan los demás datos en todos tus dispositivos.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Reemplazar los demás datos' }))
    await screen.findByText('Listo: se restauraron tus datos.')
    expect(await counts()).toEqual([1, 1, 1, 1, 1, 1])
  })
})

describe('BackupPanel and the profile', () => {
  async function profile() {
    await repos.profile.addInjury('Codo')
    await repos.profile.setWeight('2026-12-27', 80)
  }

  test('names the injuries and weights in the backup and on the phone', async () => {
    await profile()
    const backup = await exportBackup()
    await repos.profile.setWeight('2026-12-28', 81)
    await choose(backup)
    expect(screen.getByText('El respaldo tiene 0 rutinas, 0 sesiones, 0 series, 1 lesión y 1 peso corporal.')).toBeInTheDocument()
    expect(screen.getByText('Hoy tenés en el teléfono 0 rutinas, 0 sesiones, 0 series, 1 lesión y 2 pesos corporales.')).toBeInTheDocument()
  })

  test('one from before the profile says they stay as they are', async () => {
    const { injuries: _i, bodyWeights: _w, bodyweightExercises: _m, ...old } = await exportBackup()
    await profile()
    await choose(old)
    expect(screen.getByText('Las lesiones y el peso corporal quedan como están.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Reemplazar los demás datos' })).toBeInTheDocument()
  })
})

describe('BackupPanel and lab reports', () => {
  const INCLUDES = 'Incluye tus análisis. Guardalo en un lugar seguro.'
  const KEPT_LABS = 'Tus análisis quedan como están.'
  const SKIPPED = 'Los análisis del archivo no se restauran: solo los guarda la cuenta dueña.'
  const owner = { id: 'd1', username: 'duena', isOwner: true }
  const save = () => repos.labs.save(labData())

  async function chooseAs(account: typeof owner | undefined, backup: unknown) {
    const view = renderScreen('/cuenta', {
      '/cuenta': <CloudProvider api={createFakeServer().api()} account={account}><BackupPanel blocked={false} /></CloudProvider>,
    })
    await view.user.upload(screen.getByLabelText('Archivo de respaldo'), file(backup))
    await screen.findByText(/^Hoy tenés en el teléfono/)
    return view
  }

  test('says the backup includes them only if there is any', async () => {
    const view = renderScreen('/cuenta', { '/cuenta': <BackupPanel blocked={false} /> })
    await screen.findByText(/Nunca hiciste uno/)
    expect(screen.queryByText(INCLUDES)).toBeNull()
    await save()
    expect(await screen.findByText(INCLUDES)).toBeInTheDocument()
    view.unmount()
  })

  test('the confirmation says how many there are now and how many the file brings, and says the upload was discarded', async () => {
    await save()
    const backup = await exportBackup()
    await save()
    await repos.labs.saveDraft({ source: 'manual', results: [] })
    const { user } = await chooseAs(owner, backup)
    expect(screen.getByText('El respaldo tiene 0 rutinas, 0 sesiones, 0 series y 1 análisis.')).toBeInTheDocument()
    expect(screen.getByText('Hoy tenés en el teléfono 0 rutinas, 0 sesiones, 0 series y 2 análisis.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Reemplazar todos mis datos' }))
    expect(await screen.findByText(/Listo: se restauraron tus datos\. Se descartó la carga de análisis/)).toBeInTheDocument()
    expect(await db.labReports.count()).toBe(1)
  })

  test('a backup from before lab reports says they stay as they are', async () => {
    await save()
    const { labReports: _l, ...old } = await exportBackup()
    await chooseAs(owner, old)
    expect(screen.getByText(KEPT_LABS)).toBeInTheDocument()
  })

  test('on an account that is not the owner it says they are not restored', async () => {
    await save()
    const backup = await exportBackup()
    await db.labReports.clear()
    const { user } = await chooseAs(undefined, backup)
    expect(screen.getByText(SKIPPED)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Reemplazar todos mis datos' }))
    expect(await screen.findByText(/Listo: se restauraron tus datos\. Los análisis del archivo no se restauraron/)).toBeInTheDocument()
    expect(await db.labReports.count()).toBe(0)
  })
})
