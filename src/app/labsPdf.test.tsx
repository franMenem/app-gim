/** Loading a lab report from a PDF. The text reader is fake; the pages and the data are made up. */
import { act, screen, waitFor, within } from '@testing-library/react'
import { fireEvent } from '@testing-library/dom'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { db } from '../data/db'
import { createFakeServer } from '../data/sync/fakeServer'
import { labData } from '../data/labs/testLabs'
import * as t from '../domain/labs/pdf/testPages'
import type { PdfPage } from '../domain/labs/pdf/types'
import { PdfTextError, readPdfText, type PdfTextErrorCode } from '../lib/pdfText'
import { DOUBLE_TAP_MS } from '../lib/touch'
import { fakeServiceWorker } from '../test/fakeServiceWorker'
import { renderApp } from '../test/renderApp'
import { repos, resetDb } from '../test/renderScreen'

vi.mock('../lib/pdfText', async (original) => ({ ...(await original<typeof import('../lib/pdfText')>()), readPdfText: vi.fn() }))

/** To hold the saving of the draft: it is written, and the response waits. */
const saving = vi.hoisted(() => ({ hold: undefined as Promise<void> | undefined }))
vi.mock('../data/createRepos', async (original) => {
  const real = await original<typeof import('../data/createRepos')>()
  return {
    ...real,
    createRepos: (...args: Parameters<typeof real.createRepos>) => {
      const made = real.createRepos(...args)
      const save = made.labs.saveDraft
      made.labs.saveDraft = async (draft) => {
        await save(draft)
        await saving.hold
      }
      return made
    },
  }
})

const owner = { id: 'a1', username: 'duenia', isOwner: true }
const read = vi.mocked(readPdfText)
const realNow = Date.now.bind(Date)
let skew = 0
const pause = () => { skew += DOUBLE_TAP_MS }

beforeEach(async () => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  read.mockReset()
  saving.hold = undefined
  vi.spyOn(Date, 'now').mockImplementation(() => realNow() + skew)
  await resetDb()
})

/** Four results: one by sex, one with two ranges, one with a second line and an identical duplicate. */
const report = (): PdfPage[] => t.simple(
  t.row('Alfa', '1', 269, { unit: 'U/L', ref: ['Hombres: hasta 41', 'Mujeres: hasta 31'] }),
  t.row('Beta', '2.5', 295, { ref: ['Con ayuno: 2 - 13', 'Sin ayuno: 2 - 14'] }),
  t.row('Gama', '7', 321),
  [t.value('Matinal', 334)],
  t.row('Delta', '3', 347, { ref: '1 - 5' }),
  t.row('Delta', '3', 373, { ref: '1 - 5' }),
)
const plain = (): PdfPage[] => t.simple(t.row('Alfa', '1', 269, { ref: '1 - 2' }))

const file = () => new File(['inventado'], 'inventado.pdf', { type: 'application/pdf' })
const open = (path = '/analisis') => renderApp(path, { account: owner, api: createFakeServer().api() })
const button = (name: string | RegExp) => screen.getByRole('button', { name })
const findButton = (name: string | RegExp) => screen.findByRole('button', { name })
const input = () => document.querySelector<HTMLInputElement>('input[type=file]')!
type App = ReturnType<typeof open>

/** Taps the button and chooses the file. */
async function pick(app: App, picked = file(), name = 'Cargar desde un PDF') {
  await app.user.click(await findButton(name))
  await app.user.upload(input(), picked)
}
async function loaded(pages = plain()) {
  read.mockResolvedValue(pages)
  const app = open()
  await pick(app)
  return app
}
async function loadedFull() {
  const app = await loaded(report())
  await app.user.click(await findButton('Hombres'))
  await screen.findByText(/^Leí 4 resultados/)
  return app
}
const card = () => screen.getByRole('group', { name: 'Lectura del PDF' })
const draft = async () => (await repos.labs.draft())?.draft
const saveOld = (day: string, lab: string | undefined, source: 'manual' | 'pdf') =>
  repos.labs.save(labData({ day, lab, source, results: [{ id: 'x', name: 'Urea', sample: 'sangre', valueText: '30' }] }))

describe('choosing the PDF', () => {
  test('two buttons; the file picker opens within the tap', async () => {
    const app = open()
    const click = vi.spyOn(HTMLInputElement.prototype, 'click')
    fireEvent.click(await findButton('Cargar desde un PDF'))
    expect(click).toHaveBeenCalledTimes(1)
    expect(button('Cargar a mano')).toBeInTheDocument()
    expect(app.location()).toBe('/analisis')
  })

  test('with an unfinished report you have to resume or discard it, and it is not overwritten', async () => {
    await repos.labs.saveDraft({ source: 'manual', results: [{ id: 'r', name: 'Urea' }] })
    const app = open()
    const click = vi.spyOn(HTMLInputElement.prototype, 'click')
    await app.user.click(await findButton('Cargar desde un PDF'))
    expect(click).not.toHaveBeenCalled()
    expect(await screen.findByText('Tenés una carga sin terminar')).toBeInTheDocument()
    expect((await draft())?.results[0].name).toBe('Urea')
    await app.user.click(button('Descartar'))
    pause()
    await app.user.click(button('Sí, descartar'))
    read.mockResolvedValue(plain())
    await pick(app, file(), 'Elegir el PDF')
    expect(await screen.findByText(/^Leí 1 resultado\./)).toBeInTheDocument()
  })

  test('it can be cancelled while reading, and what arrives later is ignored', async () => {
    let finish!: (pages: PdfPage[]) => void
    read.mockImplementation(() => new Promise((resolve) => { finish = resolve }))
    const app = open()
    await pick(app)
    const reading = await screen.findByText('Leyendo el PDF…')
    expect(reading).toHaveAttribute('role', 'status')
    await waitFor(() => expect(reading).toHaveFocus())
    await app.user.click(button('Cancelar'))
    await waitFor(() => expect(app.location()).toBe('/analisis'))
    expect(read.mock.calls[0][1]!.signal!.aborted).toBe(true)
    await act(async () => finish(plain()))
    expect(app.location()).toBe('/analisis')
    expect(await draft()).toBeUndefined()
  })

  /** Cancels with the draft already written and the save not yet answered. */
  async function cancelWhileSaving() {
    let release!: () => void
    saving.hold = new Promise((resolve) => { release = resolve })
    const app = await loaded()
    await waitFor(async () => expect(await draft()).toBeDefined())
    await app.user.click(button('Cancelar'))
    await waitFor(() => expect(app.location()).toBe('/analisis'))
    return { app, release: () => act(async () => release()) }
  }

  test('if cancelled while saving, the draft is discarded afterwards', async () => {
    const { app, release } = await cancelWhileSaving()
    await release()
    await waitFor(async () => expect(await draft()).toBeUndefined())
    expect(app.location()).toBe('/analisis')
  })

  test('if the draft is already a different one by then, it is left alone', async () => {
    const { release } = await cancelWhileSaving()
    saving.hold = undefined
    await repos.labs.saveDraft({ source: 'manual', results: [{ id: 'r', name: 'Urea' }] })
    await release()
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
    expect((await draft())?.results[0].name).toBe('Urea')
  })

  test('the same file can be chosen again', async () => {
    const same = file()
    read.mockRejectedValue(new PdfTextError('invalid'))
    const app = open()
    await pick(app, same)
    await pick(app, same, 'Elegir otro')
    await waitFor(() => expect(read).toHaveBeenCalledTimes(2))
    expect(input().value).toBe('')
  })
})

describe('before the report form opens', () => {
  test('asks for the sex once, with the three options', async () => {
    const app = await loaded(report())
    expect(await screen.findByText('Este informe trae referencias para hombres y para mujeres. ¿Con cuáles comparo?')).toBeInTheDocument()
    expect(await draft()).toBeUndefined()
    await app.user.click(button('No comparar esas'))
    await screen.findByText(/^Leí 4 resultados/)
    expect((await draft())?.results[0].refText).toBe('Hombres: hasta 41 · Mujeres: hasta 31')
  })

  test('warns if there is already a report with the same date', async () => {
    await saveOld('2020-03-01', 'Ejemplo', 'manual')
    const app = await loaded()
    expect(await screen.findByText('Ya tenés un análisis del 1 de marzo de 2020. ¿Cargo este también?')).toBeInTheDocument()
    expect(await draft()).toBeUndefined()
    pause()
    await app.user.click(button('Cargar este también'))
    expect(await screen.findByText(/^Leí 1 resultado/)).toBeInTheDocument()
  })

  test('after choosing the sex it warns too, and the second tap of a double tap does not confirm', async () => {
    await saveOld('2020-03-01', 'Ejemplo', 'manual')
    const app = await loaded(report())
    await app.user.click(await findButton('Hombres'))
    await app.user.click(await findButton('Cargar este también'))
    expect(await draft()).toBeUndefined()
    pause()
    await app.user.click(button('Cargar este también'))
    expect(await screen.findByText(/^Leí 4 resultados/)).toBeInTheDocument()
  })

  test.each([
    ['del último cargado desde un PDF', 'pdf', 'Ejemplo Sur'],
    ['vacío si ninguno fue desde un PDF', 'manual', ''],
  ] as const)('the lab comes %s', async (_, source, expected) => {
    await saveOld('2019-01-01', 'Ejemplo Sur', source)
    await saveOld('2019-02-01', 'Ejemplo Norte', 'manual')
    await loaded()
    expect(await screen.findByLabelText('Laboratorio')).toHaveValue(expected)
  })
})

describe('the whole report load', () => {
  test('card, items to check, groups by study and no copying of rows', async () => {
    await saveOld('2019-01-01', 'Ejemplo', 'pdf')
    const app = await loadedFull()
    expect(app.location()).toBe('/analisis/nuevo')
    expect(screen.getByText('Leí 4 resultados. Compará con el PDF antes de guardar.')).toHaveFocus()
    const look = within(card()).getByRole('list')
    expect(within(look).getAllByRole('button').map((b) => b.textContent)).toEqual([
      'BetaElegí qué rango usar. Si no, no se compara.2,5',
      'GamaEl informe agrega: «Matinal».7',
    ])
    expect(card()).toHaveTextContent('Junté 1 renglón repetido e idéntico: Delta.')
    expect(screen.getByRole('heading', { name: 'PANEL INVENTADO' })).toBeInTheDocument()
    expect(screen.getByLabelText('Fecha de extracción')).toHaveValue('2020-03-01')
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
    expect(button(/^Alfa ?Sangre · Ref\. hasta 41 · Hombres/)).toBeInTheDocument()
    expect(button(/^Gama ?Sangre.*Para mirar/)).toBeInTheDocument()
  })

  test('choosing a range removes the warning, is kept on editing and reopening, and nothing extra is saved', async () => {
    const app = await loadedFull()
    await app.user.click(within(card()).getByRole('button', { name: /^Beta/ }))
    const group = screen.getByRole('group', { name: '¿Con qué rango comparo?' })
    expect(within(group).queryByRole('button', { pressed: true })).not.toBeInTheDocument()
    await app.user.click(within(group).getByRole('button', { name: 'Sin ayuno: 2 - 14' }))
    expect(screen.getByLabelText('Referencia del laboratorio (copiala tal cual)')).toHaveValue('2 - 14')
    expect(screen.getByRole('dialog')).toHaveTextContent('Salió de: Sin ayuno')
    await app.user.type(screen.getByLabelText('Unidad'), 'g')
    await app.user.click(button('Guardar'))
    pause()
    expect(within(card()).queryByRole('button', { name: /^Beta/ })).not.toBeInTheDocument()
    expect((await draft())?.results[1]).toMatchObject({ unit: 'g', refFrom: 'Sin ayuno', study: 'PANEL INVENTADO' })

    app.unmount()
    const again = open()
    await again.user.click(await findButton('Seguir'))
    expect(await screen.findByText(/^Leí 4 resultados/)).toBeInTheDocument()
    await again.user.click(button(/^Beta/))
    await again.user.click(button('No comparar'))
    expect(screen.getByLabelText('Referencia del laboratorio (copiala tal cual)')).toHaveValue('Con ayuno: 2 - 13 · Sin ayuno: 2 - 14')
    await again.user.click(button('Guardar'))
    pause()
    await again.user.click(button('Revisar y guardar'))
    pause()
    const extra = screen.queryByRole('button', { name: 'Guardar igual' })
    if (extra) await again.user.click(extra)
    await waitFor(async () => expect(await db.labReports.count()).toBe(1))
    const [saved] = await db.labReports.toArray()
    expect(saved.source).toBe('pdf')
    expect(Object.keys(saved).sort()).toEqual(['createdAt', 'day', 'id', 'results', 'source', 'updatedAt'])
    for (const result of saved.results) {
      expect(Object.keys(result).filter((key) => /study|warnings|ref(From|Options|Choice|Full)/.test(key))).toEqual([])
    }
  })

  test('typing the reference by hand stops the question; "Leí N" does not change on deleting', async () => {
    const app = await loadedFull()
    await app.user.click(within(card()).getByRole('button', { name: /^Beta/ }))
    await app.user.type(screen.getByLabelText('Referencia del laboratorio (copiala tal cual)'), ' x')
    expect(screen.queryByRole('group', { name: '¿Con qué rango comparo?' })).not.toBeInTheDocument()
    await app.user.click(button('Borrar este resultado'))
    pause()
    expect(screen.getByText(/^Leí 4 resultados/)).toBeInTheDocument()
  })

  test('a warning that is not about ranges stays as information in the bottom sheet', async () => {
    const app = await loadedFull()
    await app.user.click(within(card()).getByRole('button', { name: /^Gama/ }))
    expect(screen.getByRole('dialog')).toHaveTextContent('El informe agrega: «Matinal».')
  })
})

describe('repeated in two studies', () => {
  const twice = (second: string): PdfPage[] => t.pages([
    t.sector('QUIMICA CLINICA', 223), t.study('PANEL UNO', 241), ...t.row('Gama', '1', 269),
    t.study('PANEL DOS', 290), ...t.row('Gama', second, 310),
  ])

  test.each([
    ['2', 'Aparece dos veces con datos distintos.'],
    ['1', 'Está en más de un estudio con el mismo nombre.'],
  ])('with %s: the warning goes away when its pair is deleted', async (second, text) => {
    const app = await loaded(twice(second))
    await screen.findByText(/^Leí 2 resultados/)
    expect(within(card()).getAllByText(text)).toHaveLength(2)
    await app.user.click(within(card()).getByRole('button', { name: /^Gama \(PANEL DOS\)/ }))
    await app.user.click(button('Borrar este resultado'))
    expect(within(card()).queryByText(text)).not.toBeInTheDocument()
    expect(within(card()).queryByRole('list')).not.toBeInTheDocument()
    expect(screen.queryByText('Para mirar')).not.toBeInTheDocument()
    await waitFor(async () => expect((await draft())?.results).toMatchObject([{ name: 'Gama (PANEL UNO)', warnings: [] }]))
  })
})

describe('focus on closing the bottom sheet', () => {
  const title = () => screen.getByText(/^Leí 4 resultados/)

  test('if the row is no longer under "Para mirar", it moves to the card title', async () => {
    const app = await loadedFull()
    await app.user.click(within(card()).getByRole('button', { name: /^Beta/ }))
    await app.user.click(button('No comparar'))
    await app.user.click(button('Guardar'))
    expect(title()).toHaveFocus()
  })

  test('if it is still there, it returns to its button', async () => {
    const app = await loadedFull()
    const opener = within(card()).getByRole('button', { name: /^Gama/ })
    await app.user.click(opener)
    await app.user.click(button('Cancelar'))
    expect(opener).toHaveFocus()
  })

  test('without a card, to the row in the list', async () => {
    await repos.labs.saveDraft({ source: 'manual', day: '2020-03-01', results: [{ id: 'r', name: 'Urea', sample: 'sangre', valueText: '6.500' }] })
    const app = open('/analisis/nuevo')
    await app.user.click(await findButton('Revisar y guardar'))
    await app.user.click(within(await screen.findByRole('alert')).getByRole('button'))
    await app.user.type(screen.getByLabelText('Unidad'), 'g')
    await app.user.click(button('Guardar'))
    expect(button(/^Urea/)).toHaveFocus()
  })
})

describe('errors', () => {
  const NOT_OPENED = 'No se pudo abrir este archivo.'
  test.each<[PdfTextErrorCode, string]>([
    ['scanned', 'Este PDF es una imagen y la app no la puede leer. Podés cargarlo a mano.'],
    ['password', 'Este PDF tiene contraseña. Guardalo sin contraseña y probá de nuevo.'],
    ['invalid', `${NOT_OPENED} No es un PDF o está dañado.`],
    ['too-large', `${NOT_OPENED} Pesa más de 10 MB.`],
    ['too-many-pages', `${NOT_OPENED} Tiene más de 20 páginas.`],
    ['timeout', `${NOT_OPENED} Tardó más de 30 segundos en leerse.`],
    ['offline', 'Para leer un PDF necesitás señal.'],
    ['unsupported', 'Para leer un PDF necesitás iOS 18 o posterior.'],
  ])('%s', async (code, message) => {
    read.mockRejectedValue(new PdfTextError(code))
    const app = open()
    await pick(app)
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(message)
    await waitFor(() => expect(alert).toHaveFocus())
    expect(button('Elegir otro')).toBeInTheDocument()
    await app.user.click(button('Cargar a mano'))
    expect(app.location()).toBe('/analisis/nuevo')
    expect(await screen.findByRole('button', { name: 'Agregar resultado' })).toBeInTheDocument()
  })

  test('another format loads nothing', async () => {
    await loaded([[t.text('Cualquier cosa', 40, 100)]])
    expect(await screen.findByRole('alert')).toHaveTextContent('No reconozco este informe, así que no cargué nada. Podés cargarlo a mano.')
    expect(await draft()).toBeUndefined()
  })

  async function failDownload() {
    read.mockRejectedValue(new PdfTextError('download'))
    const app = open()
    await pick(app)
    return app
  }
  const startSession = () => db.sessions.add({
    id: 's', routineId: 'r', routineName: 'R', dayId: 'd', dayLabel: 'lunes', dayOrder: 0, startedAt: '2026-12-31T10:00:00.000Z',
  } as never)

  test('the reader did not download: the second time it offers to reload', async () => {
    const reload = vi.fn()
    const app = await failDownload()
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo bajar el lector. Probá de nuevo.')
    expect(screen.queryByRole('button', { name: 'Recargar la app' })).not.toBeInTheDocument()
    await pick(app, file(), 'Elegir otro')
    const again = await findButton('Recargar la app')
    vi.stubGlobal('location', { reload })
    fireEvent.click(again)
    expect(reload).toHaveBeenCalledTimes(1)
  })

  test('with a workout open it does not offer to reload', async () => {
    await startSession()
    const app = await failDownload()
    await screen.findByRole('alert')
    await pick(app, file(), 'Elegir otro')
    await waitFor(() => expect(read).toHaveBeenCalledTimes(2))
    await screen.findByRole('alert')
    expect(screen.queryByRole('button', { name: 'Recargar la app' })).not.toBeInTheDocument()
  })

  test('with a new version waiting it offers to update', async () => {
    const sw = fakeServiceWorker({ setup: (r) => void r.newVersion() })
    try {
      const app = await failDownload()
      expect(await screen.findByRole('alert')).toHaveTextContent('Hay una versión nueva. Actualizá la app para leer el PDF.')
      expect(screen.queryByRole('button', { name: 'Elegir otro' })).not.toBeInTheDocument()
      expect(button('Cargar a mano')).toBeInTheDocument()
      const waiting = sw.registration.waiting!
      await app.user.click(await findButton('Actualizar'))
      expect(waiting.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' })
      expect(button('Actualizando…')).toBeDisabled()
      app.unmount()
    } finally {
      sw.stop()
    }
  })

  test('with a workout open it asks you to finish it, without a button', async () => {
    await startSession()
    const sw = fakeServiceWorker({ setup: (r) => void r.newVersion() })
    try {
      const app = await failDownload()
      expect(await screen.findByText('Terminá el entrenamiento y actualizá la app.')).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Actualizar' })).not.toBeInTheDocument()
      app.unmount()
    } finally {
      sw.stop()
    }
  })
})
