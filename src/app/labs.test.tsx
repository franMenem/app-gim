/** The "Análisis" screens. All the data is made up. */
import { act, screen, waitFor, within } from '@testing-library/react'
import { fireEvent } from '@testing-library/dom'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import Dexie from 'dexie'
import { db } from '../data/db'
import { createFakeServer } from '../data/sync/fakeServer'
import { labData } from '../data/labs/testLabs'
import type { LabResult } from '../domain/labs/types'
import { DOUBLE_TAP_MS } from '../lib/touch'
import { renderApp } from '../test/renderApp'
import { repos, resetDb } from '../test/renderScreen'

const owner = { id: 'a1', username: 'duenia', isOwner: true }
const guest = { id: 'a2', username: 'ana', isOwner: false }

const realNow = Date.now.bind(Date)
let skew = 0
/** Lets the time of a double tap pass. */
const pause = () => { skew += DOUBLE_TAP_MS }

beforeEach(async () => {
  vi.restoreAllMocks()
  vi.spyOn(Date, 'now').mockImplementation(() => realNow() + skew)
  await resetDb()
})

const open = (path: string, account = owner, api = createFakeServer().api()) => renderApp(path, { account, api })
const row = (name: string, valueText: string, extra: Partial<LabResult> = {}): LabResult =>
  ({ id: name, name, sample: 'sangre', valueText, ...extra })
const glucose = (valueText: string, extra: Partial<LabResult> = {}) =>
  row('Glucosa', valueText, { unit: 'mg/dL', refText: '70 a 110', ...extra })
const saveOne = (results: LabResult[], fields = {}) =>
  repos.labs.save(labData({ day: '2026-12-14', lab: 'Ejemplo Norte', results, ...fields }))
const stored = () => db.labReports.toArray()
const draftRows = async () => (await repos.labs.draft())?.draft.results ?? []

type User = ReturnType<typeof open>['user']
const field = (label: string) => screen.getByLabelText(label)
const button = (name: string | RegExp) => screen.getByRole('button', { name })
const findButton = (name: string | RegExp) => screen.findByRole('button', { name })
const setDay = async (day: string) => fireEvent.change(await screen.findByLabelText('Fecha de extracción'), { target: { value: day } })

async function addRow(user: User, values: Record<string, string>) {
  await user.click(await findButton('Agregar resultado'))
  for (const [label, text] of Object.entries(values)) await user.type(field(label), text)
  await user.click(button('Guardar'))
  pause()
}
const REFERENCE = 'Referencia del laboratorio (copiala tal cual)'
const MARK = 'Marca o aviso del laboratorio (copialo tal cual)'

describe('only the owner account', () => {
  test('the "Cuenta" row, with the date of the latest one', async () => {
    await saveOne([glucose('90')])
    const app = open('/cuenta')
    await app.user.click(await findButton('Análisis'))
    expect(app.location()).toBe('/analisis')
  })

  test('another account does not see the row', async () => {
    open('/cuenta', guest)
    await findButton('Perfil')
    expect(screen.queryByRole('button', { name: 'Análisis' })).not.toBeInTheDocument()
  })

  test.each(['/analisis', '/analisis/nuevo', '/analisis/x/editar', '/analisis/x', '/analisis/x/consulta', '/analisis/x/evolucion/Glucosa'])('another account on %s sees nothing about lab reports', async (path) => {
    const report = await saveOne([glucose('90')])
    const app = open(path.replace('x', report.id), guest)
    await waitFor(() => expect(app.location()).toBe('/cuenta'))
    expect(screen.queryByText(/análisis|Glucosa/i)).not.toBeInTheDocument()
  })
})

describe('the list', () => {
  test('when empty it explains privacy, without the bottom menu', async () => {
    open('/analisis')
    expect(await screen.findByText('Todavía no cargaste ningún análisis.')).toBeInTheDocument()
    expect(screen.getByText(/quien administra la app puede verlos/)).toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: 'Secciones' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Borrar todos mis análisis' })).not.toBeInTheDocument()
  })

  test("counts what is out of range, what to compare, what has no reference, and the lab's warning", async () => {
    await saveOne([glucose('200', { labMark: 'Alerta', labAlert: true }), row('LDL', '120', { refText: 'según riesgo' }), row('Otro', '1')])
    open('/analisis')
    const link = await screen.findByRole('link', { name: /14\/12\/2026 · Ejemplo Norte/ })
    expect(link).toHaveTextContent('1 fuera de rango · 1 para comparar · 1 sin referencia')
    expect(link).toHaveTextContent('Aviso del laboratorio')
  })

  test('one rejected by the server says so', async () => {
    const report = await saveOne([glucose('90')])
    await db.outbox.toCollection().modify({ blocked: 'invalid' })
    const app = open('/analisis')
    expect(await screen.findByText('No se pudo subir. Lo último que cargaste está solo en este teléfono.')).toBeInTheDocument()
    await app.go(`/analisis/${report.id}`)
    expect(await screen.findByText(/No se pudo subir/)).toBeInTheDocument()
  })

  test('resuming or discarding the unfinished report, with confirmation', async () => {
    await repos.labs.saveDraft({ source: 'manual', day: '2026-12-01', results: [{ id: 'r', name: 'Urea' }] })
    const app = open('/analisis')
    await app.user.click(await findButton('Descartar'))
    pause()
    await app.user.click(button('Sí, descartar'))
    await waitFor(() => expect(screen.queryByText('Tenés una carga sin terminar')).not.toBeInTheDocument())
    expect(await repos.labs.draft()).toBeUndefined()
  })

  test('starting another report with one pending asks you to choose first', async () => {
    await repos.labs.saveDraft({ source: 'manual', results: [{ id: 'r', name: 'Urea' }] })
    const app = open('/analisis')
    await app.user.click(await findButton('Cargar a mano'))
    expect(await screen.findByText('Tenés una carga sin terminar')).toBeInTheDocument()
    expect(screen.queryByLabelText('Laboratorio')).not.toBeInTheDocument()
    await app.user.click(button('Seguir'))
    expect(await screen.findByRole('button', { name: /Urea/ })).toBeInTheDocument()
  })

  test("editing with another report's draft pending asks you to choose", async () => {
    const report = await saveOne([glucose('90')])
    await repos.labs.saveDraft({ source: 'manual', results: [{ id: 'r', name: 'Urea' }] })
    const app = open(`/analisis/${report.id}/editar`)
    await app.user.click(await findButton('Descartar'))
    pause()
    await app.user.click(button('Sí, descartar'))
    expect(await screen.findByRole('button', { name: /Glucosa/ })).toBeInTheDocument()
  })

  test('deleting all: confirms, syncs and leaves the list empty', async () => {
    await saveOne([glucose('90')])
    await saveOne([glucose('95')])
    const app = open('/analisis')
    await app.user.click(await findButton('Borrar todos mis análisis'))
    expect(screen.getByRole('dialog')).toHaveTextContent('Se borran 2 análisis')
    expect(screen.getByRole('dialog')).toHaveTextContent('otro teléfono cargó y todavía no subió')
    pause()
    await app.user.click(button('Borrar todos'))
    expect(await screen.findByText('Todavía no cargaste ningún análisis.')).toBeInTheDocument()
    expect(await stored()).toEqual([])
  })

  test('offline deleting all is not offered, and it says why', async () => {
    await saveOne([glucose('90')])
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    open('/analisis')
    expect(await screen.findByText('Para borrar todos tus análisis hace falta señal.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Borrar todos mis análisis' })).not.toBeInTheDocument()
  })
})

describe('entering a report', () => {
  test('every keystroke is kept in the draft, the half-typed row too', async () => {
    const app = open('/analisis/nuevo')
    await app.user.click(await findButton('Agregar resultado'))
    await app.user.type(field('Nombre'), 'Ferri')
    await waitFor(async () => expect((await draftRows())[0]?.name).toBe('Ferri'))
    app.unmount()
    open('/analisis')
    expect(await screen.findByText('Tenés una carga sin terminar')).toBeInTheDocument()
  })

  test('leaving without typing anything leaves no draft, and neither does cancelling a row', async () => {
    const app = open('/analisis/nuevo')
    await app.user.click(await findButton('Agregar resultado'))
    await app.user.type(field('Nombre'), 'Urea')
    await app.user.click(button('Cancelar'))
    await waitFor(async () => expect(await repos.labs.draft()).toBeUndefined())
  })

  test('shows what was understood and asks only once which number it is', async () => {
    const app = open('/analisis/nuevo')
    await app.user.click(await findButton('Agregar resultado'))
    await app.user.type(field('Nombre'), 'Leucocitos')
    await app.user.type(field(REFERENCE), '4.000 - 10.000')
    await app.user.type(field('Valor'), '6.500')
    expect(screen.getByText('Primero decinos qué número es 6.500.')).toBeInTheDocument()
    expect(screen.getByText('Vale también para la referencia.')).toBeInTheDocument()
    expect(button('6,5 (seis coma cinco)')).toBeInTheDocument()
    await app.user.click(button('6500 (seis mil quinientos)'))
    expect(field('Valor')).toHaveValue('6500')
    expect(field(REFERENCE)).toHaveValue('4000 - 10000')
    expect(screen.getByText('Se entiende: de 4.000 a 10.000')).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: /Qué número/ })).not.toBeInTheDocument()
  })

  test('a mark without saying whether it is an alert blocks; with an alert it saves', async () => {
    const app = open('/analisis/nuevo')
    await setDay('2026-12-14')
    await addRow(app.user, { Nombre: 'Potasio', Valor: '6,4', [MARK]: 'Valor de alerta' })
    await app.user.click(button('Revisar y guardar'))
    expect(screen.getByRole('alert')).toHaveTextContent('Potasio: Decinos si la marca es un aviso de alerta.')
    expect(await stored()).toEqual([])
    await app.user.click(within(screen.getByRole('alert')).getByRole('button'))
    pause()
    await app.user.click(button('Es un aviso de alerta'))
    expect(button(/Es un aviso de alerta/)).toHaveAttribute('aria-pressed', 'true')
    await app.user.click(button('Guardar'))
    pause()
    await app.user.click(button('Revisar y guardar'))
    // without a reference and flagged by the lab: it warns and lets you continue
    expect(screen.getByRole('dialog')).toHaveTextContent('El laboratorio marcó este valor')
    pause()
    await app.user.click(button('Guardar igual'))
    await waitFor(async () => expect((await stored())[0]?.results[0]).toMatchObject({ labMark: 'Valor de alerta', labAlert: true }))
  })

  test('without a date, with a future date or without a name it does not save', async () => {
    const app = open('/analisis/nuevo')
    await addRow(app.user, { Valor: '5' })
    await app.user.click(button('Revisar y guardar'))
    expect(screen.getByRole('alert')).toHaveTextContent('Poné la fecha de extracción.')
    expect(screen.getByRole('alert')).toHaveTextContent('Hay un resultado con valor y sin nombre.')
    await setDay('2999-01-01')
    await app.user.click(button('Revisar y guardar'))
    expect(screen.getByRole('alert')).toHaveTextContent('La fecha de extracción no puede ser futura.')
    expect(await stored()).toEqual([])
  })

  test('on saving it says how many rows were left empty, and two taps do not save two', async () => {
    const app = open('/analisis/nuevo')
    await setDay('2026-12-14')
    await addRow(app.user, { Nombre: 'Urea', Valor: '30' })
    await addRow(app.user, { Nombre: 'Hierro' })
    await app.user.click(button('Revisar y guardar'))
    expect(screen.getByRole('dialog')).toHaveTextContent('1 renglón quedó sin valor y no se guarda.')
    pause()
    await app.user.dblClick(button('Guardar igual'))
    await screen.findByRole('heading', { name: 'Análisis del 14/12/2026' })
    expect(await stored()).toHaveLength(1)
    expect((await stored())[0].results.map((r) => r.name)).toEqual(['Urea'])
    expect(await repos.labs.draft()).toBeUndefined()
    expect(app.location()).toBe(`/analisis/${(await stored())[0].id}`)
  })

  test('double tap on "Revisar y guardar" without warnings saves only once', async () => {
    const app = open('/analisis/nuevo')
    await setDay('2026-12-14')
    await addRow(app.user, { Nombre: 'Urea', Valor: '30' })
    const save = button('Revisar y guardar')
    act(() => {
      fireEvent.click(save)
      fireEvent.click(save)
    })
    await screen.findByRole('heading', { name: 'Análisis del 14/12/2026' })
    expect(await stored()).toHaveLength(1)
  })

  test('the second tap of "Guardar" in the bottom sheet does not save the report', async () => {
    const app = open('/analisis/nuevo')
    await setDay('2026-12-14')
    await app.user.click(button('Agregar resultado'))
    await app.user.type(field('Nombre'), 'Urea')
    await app.user.type(field('Valor'), '30')
    await app.user.click(button('Guardar'))
    await app.user.click(button('Revisar y guardar'))
    expect(await stored()).toEqual([])
  })

  test('using the same rows, and changing lab empties what was copied', async () => {
    await saveOne([glucose('90')], { day: '2026-06-02' })
    const app = open('/analisis/nuevo')
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
    await app.user.type(await screen.findByLabelText('Laboratorio'), 'ejemplo norte')
    await app.user.click(screen.getByRole('checkbox', { name: /Usar los mismos renglones del 02\/06\/2026/ }))
    expect(button(/Glucosa/)).toHaveTextContent('Ref. 70 a 110')
    expect(button(/Glucosa/)).toHaveTextContent('Sin valor')
    await app.user.clear(field('Laboratorio'))
    await app.user.type(field('Laboratorio'), 'Ejemplo Sur')
    await app.user.tab()
    expect(screen.getByRole('alert')).toHaveTextContent('vacié las unidades y los rangos copiados de 1 renglón')
    expect(button(/Glucosa/)).not.toHaveTextContent('Ref.')
    await waitFor(async () => expect((await draftRows())[0].refText).toBeUndefined())
  })

  test('with 150 rows it does not let you add more', async () => {
    await repos.labs.saveDraft({ source: 'manual', results: Array.from({ length: 150 }, (_, i) => ({ id: `r${i}`, name: `R${i}` })) })
    open('/analisis/nuevo')
    expect(await findButton('Agregar resultado')).toBeDisabled()
    expect(screen.getByText('Llegaste al tope de 150 resultados por análisis.')).toBeInTheDocument()
  })

  test('the fields have length limits', async () => {
    const app = open('/analisis/nuevo')
    expect(await screen.findByLabelText('Laboratorio')).toHaveAttribute('maxlength', '80')
    expect(field('Nota o pregunta propia (opcional)')).toHaveAttribute('maxlength', '1000')
    await app.user.click(button('Agregar resultado'))
    const limits = { Nombre: 120, Valor: 60, Unidad: 30, [REFERENCE]: 300, [MARK]: 80 }
    for (const [label, max] of Object.entries(limits)) expect(field(label)).toHaveAttribute('maxlength', String(max))
  })
})

describe('editing', () => {
  test('saves the change and goes back to the detail', async () => {
    const report = await saveOne([glucose('90')])
    const app = open(`/analisis/${report.id}`)
    await app.user.click(await findButton('Editar'))
    await app.user.click(await findButton(/Glucosa/))
    await app.user.clear(field('Valor'))
    await app.user.type(field('Valor'), '95')
    await app.user.click(button('Guardar'))
    pause()
    await app.user.click(button('Revisar y guardar'))
    await waitFor(() => expect(app.location()).toBe(`/analisis/${report.id}`))
    expect((await stored())[0].results[0].valueText).toBe('95')
  })

  test('deleted from another phone while editing: it warns and does not recreate it', async () => {
    const report = await saveOne([glucose('90')])
    const app = open(`/analisis/${report.id}/editar`)
    await app.user.type(await screen.findByLabelText('Laboratorio'), ' 2')
    await act(() => repos.labs.remove(report.id))
    expect(await screen.findByText('Este análisis se borró')).toBeInTheDocument()
    expect(screen.queryByLabelText('Laboratorio')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Volver a Análisis' })).toHaveAttribute('href', '/analisis')
    expect(await stored()).toEqual([])
    expect(await repos.labs.draft()).toBeUndefined()
  })

  /** As it arrives from a sync: the row changes without touching the draft. */
  const remoteChange = (id: string) =>
    act(() => db.labReports.update(id, { note: 'del otro', updatedAt: '2999-01-01T00:00:00.000Z' }))

  test('changed on another phone: saving mine', async () => {
    const report = await saveOne([glucose('90')])
    const app = open(`/analisis/${report.id}/editar`)
    await app.user.type(await screen.findByLabelText('Laboratorio'), ' 2')
    await remoteChange(report.id)
    expect(await screen.findByText('Este análisis cambió en otro teléfono')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Revisar y guardar' })).not.toBeInTheDocument()
    await app.user.click(button('Guardar lo mío'))
    await waitFor(async () => expect((await stored())[0].lab).toBe('Ejemplo Norte 2'))
    expect((await stored())[0].note).toBeUndefined()
  })

  test('changed on another phone: discarding the draft', async () => {
    const report = await saveOne([glucose('90')])
    const app = open(`/analisis/${report.id}/editar`)
    await app.user.type(await screen.findByLabelText('Laboratorio'), ' 2')
    app.unmount()
    await remoteChange(report.id)
    const again = open(`/analisis/${report.id}/editar`)
    await again.user.click(await findButton('Descartar el borrador'))
    await waitFor(() => expect(again.location()).toBe(`/analisis/${report.id}`))
    expect((await stored())[0]).toMatchObject({ lab: 'Ejemplo Norte', note: 'del otro' })
    expect(await repos.labs.draft()).toBeUndefined()
  })

  test('without having touched anything, it shows what arrived', async () => {
    const report = await saveOne([glucose('90')])
    open(`/analisis/${report.id}/editar`)
    await screen.findByLabelText('Laboratorio')
    await remoteChange(report.id)
    await waitFor(() => expect(field('Nota o pregunta propia (opcional)')).toHaveValue('del otro'))
    expect(screen.queryByText('Este análisis cambió en otro teléfono')).not.toBeInTheDocument()
  })
})

describe('detail', () => {
  test('groups in order, warnings, full values and comparison with the previous one', async () => {
    await saveOne([glucose('90'), row('Vitamina D', '70', { unit: 'nmol/L', refText: '75 a 250' })], { day: '2026-06-02' })
    await repos.labs.save(labData({ day: '2026-08-20', lab: 'Ejemplo Sur', results: [row('Ferritina', '41', { unit: 'ng/mL', refText: '30 a 400' })] }))
    const report = await saveOne([
      row('Proteínas', 'No detectable', { sample: 'orina', refText: 'No detectable' }),
      row('Colesterol LDL', '128', { refText: 'Óptimo: menor de 100 · Límite: 130 a 159' }),
      row('Sodio', '140'),
      row('Ferritina', '22', { unit: 'ng/mL', refText: '30 a 400' }),
      glucose('120'),
    ], { note: 'Preguntar' })
    open(`/analisis/${report.id}`)
    await screen.findByRole('heading', { name: 'Análisis del 14/12/2026' })
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
      'Fuera del rango del laboratorio', 'Compará vos', 'Sin referencia', 'Dentro del rango del laboratorio', 'Tu nota',
    ])
    expect(screen.getByText(/La app no sabe qué tan importante/)).toBeInTheDocument()
    expect(screen.getByText('5 resultados · 2 fuera de rango · 1 para comparar vos · 1 sin referencia')).toBeInTheDocument()
    expect(screen.getByText('Antes: 90 (02/06/2026) · +30 · Antes estaba dentro del rango')).toBeInTheDocument()
    expect(screen.getByText('Antes: 41 ng/mL, ref. 30 a 400 (20/08/2026, Ejemplo Sur) · Pueden medir distinto')).toBeInTheDocument()
    expect(screen.getByText('Referencia del laboratorio: «Óptimo: menor de 100 · Límite: 130 a 159»')).toBeInTheDocument()
    expect(screen.getByText('Esta referencia no es un solo rango, así que la app no la marca.')).toBeInTheDocument()
    expect(screen.getByText('Proteínas (orina)')).toBeInTheDocument()
    expect(screen.getByText('Coincide con la referencia')).toBeInTheDocument()
    expect(screen.getByText('Dentro del rango no quiere decir que esté todo bien.')).toBeInTheDocument()
    expect(screen.getByText('Una diferencia chica puede ser variación normal o de la medición.')).toBeInTheDocument()
  })

  test('equivalent units and names: converts the previous one, and with another lab does not subtract', async () => {
    await saveOne([glucose('100'), row('25-OH vitamina D', '70', { unit: 'nmol/L', refText: '75 a 250' })], { day: '2026-06-02' })
    await repos.labs.save(labData({ day: '2026-08-20', lab: 'Ejemplo Sur', results: [row('Uremia', '6,66', { unit: 'mmol/L' })] }))
    const report = await saveOne([
      row('Glucemia', '6,1', { unit: 'mmol/L', refText: '3,9 a 6,1' }),
      row('Vitamina D (25-OH)', '25', { unit: 'ng/mL', refText: '30 a 100' }),
      row('Urea', '40', { unit: 'mg/dL' }),
    ])
    open(`/analisis/${report.id}`)
    expect(await screen.findByText('Antes: 100 mg/dL = 5,6 mmol/L, calculado por la app (02/06/2026) · +0,5')).toBeInTheDocument()
    // same lab: 25 − 28.04
    expect(screen.getByText('Antes: 70 nmol/L = 28 ng/mL, calculado por la app (02/06/2026) · −3')).toBeInTheDocument()
    expect(screen.getByText('Antes: 6,66 mmol/L (20/08/2026, Ejemplo Sur) · Pueden medir distinto')).toBeInTheDocument()
    expect(screen.getByText('= 40,0 mg/dL, calculado por la app')).toBeInTheDocument()
  })

  test('with a lab warning within the range, it goes first and replaces the general notice', async () => {
    const report = await saveOne([glucose('200'), row('Potasio', '4', { refText: '3 a 5', labMark: 'Llamar', labAlert: true })])
    open(`/analisis/${report.id}`)
    expect(await screen.findByRole('alert')).toHaveTextContent('Tu laboratorio marcó Potasio: «Llamar»')
    expect(screen.getByRole('alert')).toHaveTextContent('Llamá ahora al laboratorio')
    expect(screen.queryByText(/La app no sabe qué tan importante/)).not.toBeInTheDocument()
    expect(screen.getAllByRole('heading', { level: 2 })[0]).toHaveTextContent('Con aviso del laboratorio')
  })

  test('with two warnings it lists them, each with its name', async () => {
    const alert = (labMark: string) => ({ labMark, labAlert: true })
    const report = await saveOne([row('Potasio', '7', alert('Alto')), row('Sodio', '120', { ...alert('Bajo'), sample: 'orina' })])
    open(`/analisis/${report.id}`)
    const items = within(await screen.findByRole('alert')).getAllByRole('listitem')
    expect(items.map((item) => item.textContent)).toEqual(['Potasio: «Alto»', 'Sodio (orina): «Bajo»'])
  })

  test('each result within range says so for screen readers too', async () => {
    const report = await saveOne([glucose('90'), row('Urea', '30', { refText: '10 a 50' })])
    open(`/analisis/${report.id}`)
    const section = await screen.findByRole('region', { name: 'Dentro del rango del laboratorio' })
    for (const item of within(section).getAllByRole('listitem')) expect(item).toHaveTextContent('Dentro del rango')
  })

  test('deleting with confirmation, without two quick taps deleting', async () => {
    const report = await saveOne([glucose('90')])
    const app = open(`/analisis/${report.id}`)
    await app.user.click(await findButton('Borrar'))
    const dialog = screen.getByRole('dialog')
    expect(dialog).toHaveTextContent('Se borra el resultado')
    expect(dialog).toHaveTextContent('No llega a los respaldos que hayas descargado.')
    await app.user.click(within(dialog).getByRole('button', { name: 'Borrar' }))
    expect(await stored()).toHaveLength(1)
    pause()
    await app.user.click(within(dialog).getByRole('button', { name: 'Borrar' }))
    await waitFor(() => expect(app.location()).toBe('/analisis'))
    expect(await stored()).toEqual([])
  })

  test('deleted on another phone while being viewed', async () => {
    const report = await saveOne([glucose('90')])
    open(`/analisis/${report.id}`)
    await screen.findByRole('button', { name: 'Editar' })
    await act(() => repos.labs.remove(report.id))
    expect(await screen.findByText('Este análisis se borró')).toBeInTheDocument()
  })
})

describe('trend', () => {
  const vitamin = (valueText: string, unit = 'ng/mL', refText = '30 a 100') => row('25-OH vitamina D', valueText, { unit, refText })
  const chart = () => screen.findByRole('img', { name: /^Gráfico de/ })
  const measurementItems = () => within(screen.getByRole('region', { name: 'Mediciones' })).getAllByRole('listitem')

  test('opens by tapping the result, with no names or values in the address, and goes back to the detail', async () => {
    const report = await saveOne([vitamin('25')])
    const app = open(`/analisis/${report.id}`)
    await app.user.click(await screen.findByRole('link', { name: /25-OH vitamina D/ }))
    expect(app.location()).toBe(`/analisis/${report.id}/evolucion/25-OH%20vitamina%20D`)
    await app.user.click(await screen.findByRole('link', { name: 'Volver al análisis' }))
    expect(app.location()).toBe(`/analisis/${report.id}`)
  })

  test('two labs with different units: shown together, without joining points or subtracting', async () => {
    await saveOne([vitamin('33')], { day: '2025-11-10' })
    await repos.labs.save(labData({ day: '2026-08-20', lab: 'Ejemplo Sur', results: [vitamin('70', 'nmol/L', '75 a 250')] }))
    const report = await saveOne([vitamin('25')])
    open(`/analisis/${report.id}/evolucion/25-OH%20vitamina%20D`)
    expect(await chart()).toHaveAccessibleName(
      'Gráfico de 25-OH vitamina D en ng/mL. 10/11/2025: 33, Ejemplo Norte. 20/08/2026: 28, Ejemplo Sur, por debajo del rango. 14/12/2026: 25, Ejemplo Norte, por debajo del rango.',
    )
    expect(screen.getAllByTestId('point')).toHaveLength(3)
    expect(screen.queryByTestId('link')).not.toBeInTheDocument()
    expect(screen.getByText('Son laboratorios distintos: pueden medir distinto. Por eso no se muestra la diferencia.')).toBeInTheDocument()
    const [newest, middle] = measurementItems()
    expect(newest).toHaveTextContent('14/12/2026')
    // the range is evaluated in the original unit, and what is converted goes separately
    expect(middle).toHaveTextContent('70 nmol/L')
    expect(middle).toHaveTextContent('Ejemplo Sur')
    expect(middle).toHaveTextContent('Ref. 75 a 250')
    expect(middle).toHaveTextContent('↓ Por debajo')
    expect(middle).toHaveTextContent('= 28 ng/mL, calculado por la app')
    expect(document.body.textContent).not.toMatch(/[+−]\d/)
  })

  test('joins consecutive ones from the same lab; a value with a sign or text gets no point', async () => {
    await saveOne([vitamin('<8')], { day: '2026-01-01' })
    await saveOne([vitamin('31')], { day: '2026-03-01' })
    await saveOne([vitamin('pendiente')], { day: '2026-05-01' })
    const report = await saveOne([vitamin('35')])
    open(`/analisis/${report.id}/evolucion/25-OH%20vitamina%20D`)
    await chart()
    expect(screen.getAllByTestId('point')).toHaveLength(2)
    expect(screen.getAllByTestId('link')).toHaveLength(1)
    expect(measurementItems()).toHaveLength(4)
    expect(screen.queryByText(/pueden medir distinto/i)).not.toBeInTheDocument()
  })

  test('with a single measurement, and no lab', async () => {
    const report = await saveOne([vitamin('25')], { lab: undefined })
    open(`/analisis/${report.id}/evolucion/25-OH%20vitamina%20D`)
    expect(await chart()).toHaveAccessibleName(/Sin laboratorio/)
    expect(screen.getAllByTestId('point')).toHaveLength(1)
    expect(document.body.innerHTML).not.toContain('NaN')
  })

  test('without any number there is no chart', async () => {
    const report = await saveOne([row('Proteínas', 'No detectable', { sample: 'orina', refText: 'No detectable' })])
    open(`/analisis/${report.id}/evolucion/Prote%C3%ADnas`)
    expect(await screen.findByRole('heading', { name: 'Proteínas (orina)' })).toBeInTheDocument()
    await screen.findByRole('region', { name: 'Mediciones' })
    expect(screen.queryByRole('img', { name: /Gráfico/ })).not.toBeInTheDocument()
    expect(measurementItems()).toHaveLength(1)
  })

  test('a result that is not there, and a deleted report', async () => {
    const report = await saveOne([vitamin('25')])
    const app = open(`/analisis/${report.id}/evolucion/otro`)
    expect(await screen.findByText('Ese resultado ya no está en este análisis.')).toBeInTheDocument()
    await app.go(`/analisis/${report.id}/evolucion/25-OH%20vitamina%20D`)
    await chart()
    await act(() => repos.labs.remove(report.id))
    expect(await screen.findByText('Este análisis se borró')).toBeInTheDocument()
    expect(screen.queryByRole('img', { name: /Gráfico/ })).not.toBeInTheDocument()
  })
})

describe('"Para la consulta"', () => {
  const ALWAYS = ['¿Hace falta repetir algo? ¿Cuándo?', '¿Algo que tomo o que hice antes de la extracción pudo influir?']
  const HIGH = '¿Qué significa en mi caso que Glucosa esté por encima del rango de este laboratorio?'
  const own = () => screen.findByLabelText('Tu pregunta')
  const clipboard = () => {
    const writeText = vi.fn(async (_text: string) => {})
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    return writeText
  }
  const note = async () => (await stored())[0]?.note
  const remoteNote = (id: string, text: string) =>
    act(() => db.labReports.update(id, { note: text, updatedAt: '2999-01-01T00:00:00.000Z' }))
  afterEach(() => {
    Reflect.deleteProperty(navigator, 'share')
    Reflect.deleteProperty(navigator, 'clipboard')
  })

  test('opens from the detail; unchecked questions are not copied, and your own is kept as a note', async () => {
    const report = await saveOne([glucose('200')])
    const app = open(`/analisis/${report.id}`)
    await app.user.click(await findButton('Para la consulta'))
    expect(app.location()).toBe(`/analisis/${report.id}/consulta`)
    const writeText = clipboard()
    expect((await screen.findAllByRole('checkbox')).every((box) => (box as HTMLInputElement).checked)).toBe(true)
    await app.user.click(screen.getByRole('checkbox', { name: ALWAYS[0] }))
    await app.user.type(await own(), '¿Puedo entrenar igual?')
    await app.user.click(button('Copiar'))
    expect(writeText).toHaveBeenCalledWith([HIGH, ALWAYS[1], '¿Puedo entrenar igual?'].map((q) => `- ${q}`).join('\n'))
    expect(await screen.findByText('Preguntas copiadas.')).toBeInTheDocument()
    await waitFor(async () => expect(await note()).toBe('¿Puedo entrenar igual?'))
    expect((await stored())[0].results).toHaveLength(1)
    expect(document.body.textContent).not.toMatch(/crítico|grave|normal|mejoró|empeoró/i)
    // the checkboxes are not saved
    app.unmount()
    open(`/analisis/${report.id}/consulta`)
    expect(await screen.findByRole('checkbox', { name: ALWAYS[0] })).toBeChecked()
    expect(await own()).toHaveValue('¿Puedo entrenar igual?')
  })

  test('shares the text if the phone can; if not, only copies', async () => {
    const report = await saveOne([glucose('90')])
    const app = open(`/analisis/${report.id}/consulta`)
    await findButton('Copiar')
    expect(screen.queryByRole('button', { name: 'Compartir' })).not.toBeInTheDocument()
    app.unmount()
    const share = vi.fn(async () => {})
    Object.defineProperty(navigator, 'share', { configurable: true, value: share })
    const again = open(`/analisis/${report.id}/consulta`)
    await again.user.click(await findButton('Compartir'))
    expect(share).toHaveBeenCalledWith({ text: ALWAYS.map((q) => `- ${q}`).join('\n') })
  })

  test('if it cannot be copied, it leaves the text in view', async () => {
    const report = await saveOne([glucose('90')])
    const app = open(`/analisis/${report.id}/consulta`)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => { throw new Error('no') } } })
    await app.user.click(await findButton('Copiar'))
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo copiar.')
  })

  test('typing it and leaving right away saves it too', async () => {
    const report = await saveOne([glucose('90')])
    const app = open(`/analisis/${report.id}/consulta`)
    await app.user.type(await own(), 'Mía')
    app.unmount()
    await waitFor(async () => expect(await note()).toBe('Mía'))
  })

  test('with an unfinished edit of this report it does not overwrite it', async () => {
    const report = await saveOne([glucose('90')], { note: 'guardada' })
    const draft = { reportId: report.id, baseUpdatedAt: report.updatedAt, source: 'manual' as const, day: report.day, results: report.results, note: 'en el borrador' }
    await repos.labs.saveDraft(draft)
    const app = open(`/analisis/${report.id}/consulta`)
    expect(await screen.findByText(/cambios sin terminar/)).toBeInTheDocument()
    expect(await own()).toHaveAttribute('readonly')
    app.unmount()
    expect((await repos.labs.draft())?.draft).toEqual(draft)
    expect(await note()).toBe('guardada')
  })

  test('without having typed, it shows the one that arrived from another phone', async () => {
    const report = await saveOne([glucose('90')])
    open(`/analisis/${report.id}/consulta`)
    await own()
    await remoteNote(report.id, 'del otro')
    await waitFor(async () => expect(await own()).toHaveValue('del otro'))
    expect(screen.queryByText('Este análisis cambió en otro teléfono')).not.toBeInTheDocument()
  })

  test.each([['Dejar esa', 'del otro'], ['Guardar la mía', 'mía']])('it changed on another phone while typing: %s', async (choice, expected) => {
    const report = await saveOne([glucose('90')])
    const app = open(`/analisis/${report.id}/consulta`)
    await app.user.type(await own(), 'mía')
    await remoteNote(report.id, 'del otro')
    expect(await screen.findByText('Este análisis cambió en otro teléfono')).toBeInTheDocument()
    await app.user.click(button(choice))
    await waitFor(async () => expect(await note()).toBe(expected))
    expect(await own()).toHaveValue(expected)
  })

  test('saving mine does not flash the other one if the list is slow to find out', async () => {
    const report = await saveOne([glucose('90')])
    const app = open(`/analisis/${report.id}/consulta`)
    await app.user.type(await own(), 'mía')
    await remoteNote(report.id, 'del otro')
    await screen.findByText('Este análisis cambió en otro teléfono')
    const get = db.labReports.get.bind(db.labReports)
    vi.spyOn(db.labReports, 'get').mockImplementation(((id: string) => {
      // inside a transaction (on saving) one cannot wait
      if (Dexie.currentTransaction?.mode === 'readwrite') return get(id)
      return Dexie.waitFor(get(id).then((found) => new Promise((resolve) => setTimeout(() => resolve(found), 150))))
    }) as never)
    await app.user.click(button('Guardar la mía'))
    await waitFor(async () => expect(await note()).toBe('mía'), { interval: 5 })
    await act(() => new Promise((resolve) => setTimeout(resolve, 40)))
    expect(await own()).toHaveValue('mía')
  })

  test('deleted while typing: it warns and does not recreate it', async () => {
    const report = await saveOne([glucose('90')])
    const app = open(`/analisis/${report.id}/consulta`)
    await app.user.type(await own(), 'mía')
    await act(() => repos.labs.remove(report.id))
    expect(await screen.findByText('Este análisis se borró')).toBeInTheDocument()
    expect(screen.queryByLabelText('Tu pregunta')).not.toBeInTheDocument()
    expect(await stored()).toEqual([])
  })
})

describe('review fixes', () => {
  const REF = REFERENCE
  const chartOf = async () => screen.findByRole('img', { name: /^Gráfico de/ })

  test('the long axis labels fit, and the values neither overlap them nor overflow', async () => {
    const platelets = (valueText: string) => row('Plaquetas', valueText, { unit: '/mm³' })
    await saveOne([platelets('250000')], { day: '2026-01-01' })
    const report = await saveOne([platelets('1250000')])
    open(`/analisis/${report.id}/evolucion/Plaquetas`)
    const svg = await chartOf()
    const [line] = svg.querySelectorAll('line')
    const grid = Number(line.getAttribute('x1'))
    for (const text of svg.querySelectorAll('text[text-anchor="end"]')) {
      expect(Number(text.getAttribute('x')), text.textContent!).toBeGreaterThanOrEqual(text.textContent!.length * 6.5)
      expect(grid).toBeGreaterThan(Number(text.getAttribute('x')))
    }
    const values = [...svg.querySelectorAll('text[font-weight="700"]')]
    expect(values).toHaveLength(2)
    for (const text of values) {
      const half = text.textContent!.length * 3.8
      expect(Number(text.getAttribute('x')) - half, text.textContent!).toBeGreaterThanOrEqual(grid)
      expect(Number(text.getAttribute('x')) + half, text.textContent!).toBeLessThanOrEqual(320)
    }
  })

  test('changing the mark text asks again whether it is an alert', async () => {
    const app = open('/analisis/nuevo')
    await app.user.click(await findButton('Agregar resultado'))
    await app.user.type(field(MARK), 'H')
    await app.user.click(button('Es solo una marca'))
    await app.user.type(field(MARK), ' alerta')
    expect(button('Es solo una marca')).toHaveAttribute('aria-pressed', 'false')
    await waitFor(async () => expect((await draftRows())[0]).not.toHaveProperty('labAlert'))
  })

  test('unchecking "Usar los mismos renglones" keeps whatever has something typed', async () => {
    await saveOne([
      glucose('90'), row('Urea', '30', { refText: '10 a 50' }), row('Sodio', '140', { unit: 'mmol/L' }),
      row('Potasio', '4'), row('Cloro', '100'), row('Calcio', '9', { unit: 'mg/dL' }),
    ], { day: '2026-06-02' })
    const app = open('/analisis/nuevo')
    await app.user.type(await screen.findByLabelText('Laboratorio'), 'Ejemplo Norte')
    await app.user.click(screen.getByRole('checkbox'))
    const change = async (name: RegExp, edit: () => Promise<void>) => {
      await app.user.click(button(name))
      await edit()
      await app.user.click(button('Guardar'))
      pause()
    }
    await change(/^Urea/, () => app.user.type(field(MARK), 'H'))
    await change(/^Sodio/, () => app.user.clear(field('Unidad')))
    await change(/^Potasio/, () => app.user.type(field('Nombre'), ' sérico'))
    await change(/^Cloro/, () => app.user.type(field(REF), 'hasta 110'))
    await change(/^Calcio/, () => app.user.click(button('Orina')))
    await app.user.click(screen.getByRole('checkbox'))
    await waitFor(async () => expect((await draftRows()).map((r) => r.name)).toEqual(['Urea', 'Sodio', 'Potasio sérico', 'Cloro', 'Calcio']))
  })

  test('what was emptied by changing lab does not count as typed', async () => {
    await saveOne([glucose('90')], { day: '2026-06-02' })
    const app = open('/analisis/nuevo')
    await app.user.type(await screen.findByLabelText('Laboratorio'), 'Ejemplo Norte')
    await app.user.click(screen.getByRole('checkbox'))
    await app.user.clear(field('Laboratorio'))
    await app.user.type(field('Laboratorio'), 'Ejemplo Sur')
    await app.user.tab()
    await app.user.click(screen.getByRole('checkbox'))
    expect(screen.queryByRole('button', { name: /^Glucosa/ })).not.toBeInTheDocument()
  })

  test('cancelling the bottom sheet without changes leaves no draft; with changes it goes back to how it was', async () => {
    const report = await saveOne([glucose('90')])
    const app = open(`/analisis/${report.id}/editar`)
    await app.user.click(await findButton(/^Glucosa/))
    await app.user.click(button('Cancelar'))
    expect(await repos.labs.draft()).toBeUndefined()
    await app.user.click(button(/^Glucosa/))
    await app.user.type(field('Valor'), '1')
    await app.user.click(button('Cancelar'))
    expect(button(/^Glucosa/)).toHaveTextContent('90 mg/dL')
    await waitFor(async () => expect(await repos.labs.draft()).toBeUndefined())
  })

  test.each([['without touching anything', ''], ['after typing', '1']])('cancelling %s does not revert what arrived from another phone', async (_, typed) => {
    const report = await saveOne([glucose('90')])
    const app = open(`/analisis/${report.id}/editar`)
    await app.user.click(await findButton(/^Glucosa/))
    if (typed) await app.user.type(field('Valor'), typed)
    await act(() => db.labReports.update(report.id, { results: [glucose('99')], updatedAt: '2999-01-01T00:00:00.000Z' }))
    await app.user.click(button('Cancelar'))
    await waitFor(() => expect(button(/^Glucosa/)).toHaveTextContent('99 mg/dL'))
    expect(screen.queryByText('Este análisis cambió en otro teléfono')).not.toBeInTheDocument()
    await waitFor(async () => expect(await repos.labs.draft()).toBeUndefined())
    expect((await stored())[0].results[0].valueText).toBe('99')
  })

  test('if leaving the lab field emptied something, the first "Revisar y guardar" stops', async () => {
    await saveOne([glucose('90')], { day: '2026-06-02' })
    const app = open('/analisis/nuevo')
    await setDay('2026-12-14')
    await app.user.type(field('Laboratorio'), 'Ejemplo Norte')
    await app.user.click(screen.getByRole('checkbox'))
    await app.user.click(button(/^Glucosa/))
    await app.user.type(field('Valor'), '95')
    await app.user.click(button('Guardar'))
    pause()
    await app.user.type(field('Laboratorio'), ' Dos')
    await app.user.click(button('Revisar y guardar'))
    expect(screen.getByRole('alert')).toHaveTextContent('vacié las unidades y los rangos copiados')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(await stored()).toHaveLength(1)
    pause()
    await app.user.click(button('Revisar y guardar'))
    // the second time it continues: the usual controls remain
    expect(screen.getByRole('dialog')).toHaveTextContent('Falta la unidad')
    pause()
    await app.user.click(button('Guardar igual'))
    await waitFor(async () => expect(await stored()).toHaveLength(2))
  })

  const conflict = async () => {
    const report = await saveOne([glucose('90')])
    const app = open(`/analisis/${report.id}`)
    await app.user.click(await findButton('Para la consulta'))
    await app.user.type(await screen.findByLabelText('Tu pregunta'), 'mía')
    await act(() => db.labReports.update(report.id, { note: 'del otro', updatedAt: '2999-01-01T00:00:00.000Z' }))
    await screen.findByText('Este análisis cambió en otro teléfono')
    return { app, path: `/analisis/${report.id}/consulta`, detail: `/analisis/${report.id}` }
  }
  const leaving = () => screen.findByRole('dialog', { name: 'Antes de salir' })

  test.each(['the back link', 'the back gesture'])('with the note in conflict, %s asks you to choose before leaving', async (how) => {
    const { app, path, detail } = await conflict()
    const leave = () => (how === 'the back gesture' ? app.back() : app.user.click(screen.getByRole('link', { name: 'Volver al análisis' })))
    await leave()
    const sheet = await leaving()
    expect(app.location()).toBe(path)
    expect(screen.getByLabelText('Tu pregunta')).toHaveValue('mía')
    await app.user.click(within(sheet).getByRole('button', { name: 'Seguir acá' }))
    await leave()
    await app.user.click(within(await leaving()).getByRole('button', { name: 'Guardar la mía y salir' }))
    await waitFor(() => expect(app.location()).toBe(detail))
    await waitFor(async () => expect((await stored())[0].note).toBe('mía'))
  })

  test('leaving and keeping the other one, and resolving on the screen leaves no extra history step', async () => {
    const first = await conflict()
    await first.app.back()
    await first.app.user.click(within(await leaving()).getByRole('button', { name: 'Dejar la otra y salir' }))
    await waitFor(() => expect(first.app.location()).toBe(first.detail))
    expect((await stored())[0].note).toBe('del otro')
    first.app.unmount()
    await resetDb()
    const second = await conflict()
    await second.app.user.click(button('Dejar esa'))
    await second.app.back()
    await waitFor(() => expect(second.app.location()).toBe(second.detail))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})

describe('last pass of the review', () => {
  const clash = async (before?: string) => {
    const report = await saveOne([glucose('90')], before ? { note: before } : {})
    const app = open(`/analisis/${report.id}/consulta`)
    const box = async () => screen.findByLabelText('Tu pregunta')
    await app.user.type(await box(), ' mía')
    await act(() => db.labReports.update(report.id, { note: 'del otro', updatedAt: '2999-01-01T00:00:00.000Z' }))
    await screen.findByText('Este análisis cambió en otro teléfono')
    return { app, box }
  }

  test.each([['clearing the field', undefined], ['going back to the previous text', 'base']])('with the note in conflict, %s does not adopt the other one on its own', async (_, before) => {
    const { app, box } = await clash(before)
    await app.user.clear(await box())
    if (before) await app.user.type(await box(), before)
    await act(() => new Promise((resolve) => setTimeout(resolve, 1000)))
    expect(await box()).toHaveValue(before ?? '')
    expect(screen.getByText('Este análisis cambió en otro teléfono')).toBeInTheDocument()
    expect((await stored())[0].note).toBe('del otro')
    await app.user.click(button('Guardar la mía'))
    await waitFor(async () => expect((await stored())[0].note ?? '').toBe(before ?? ''))
    expect(await box()).toHaveValue(before ?? '')
    expect(screen.queryByText('Este análisis cambió en otro teléfono')).not.toBeInTheDocument()
  })

  const percent = (valueText: string) => row('Neutrófilos', valueText, { unit: '%' })
  const absolute = (valueText: string) => row('Neutrófilos', valueText, { unit: '/mm³' })

  test.each(['Ejemplo Norte', 'Ejemplo Sur'])('checking, filling in, unchecking and checking again does not duplicate (%s)', async (lab) => {
    await saveOne([percent('55'), absolute('4100'), glucose('90')], { day: '2026-06-02' })
    const app = open('/analisis/nuevo')
    await app.user.type(await screen.findByLabelText('Laboratorio'), lab)
    await app.user.click(screen.getByRole('checkbox'))
    const names = async () => (await draftRows()).map((r) => r.name)
    await waitFor(async () => expect(await names()).toEqual(['Neutrófilos', 'Neutrófilos', 'Glucosa']))
    await app.user.click(button(/^Glucosa/))
    await app.user.type(field('Valor'), '95')
    if (lab === 'Ejemplo Sur') await app.user.type(field('Unidad'), 'mg/dL')
    await app.user.click(button('Guardar'))
    pause()
    await app.user.click(screen.getByRole('checkbox'))
    await waitFor(async () => expect(await names()).toEqual(['Glucosa']))
    await app.user.click(screen.getByRole('checkbox'))
    await waitFor(async () => expect(await names()).toEqual(['Glucosa', 'Neutrófilos', 'Neutrófilos']))
  })

  test('numbers are shown with thousands separators, without changing what is stored', async () => {
    const cells = (valueText: string) => row('Plaquetas', valueText, { unit: '/mm³', refText: '150000 a 400000' })
    await saveOne([cells('250000')], { day: '2026-06-02' })
    const report = await saveOne([cells('1250000'), row('Recuento', '6500', { refText: 'ver al dorso 1000' })])
    const app = open(`/analisis/${report.id}`)
    expect(await screen.findByText('1.250.000')).toBeInTheDocument()
    expect(screen.getByText(/^Antes: 250\.000 /)).toBeInTheDocument()
    expect(screen.getAllByText('Ref. 150000 a 400000').length).toBeGreaterThan(0)
    await app.user.click(button('Para la consulta'))
    expect(await screen.findByText(/¿Cómo leo Recuento 6\.500 con la referencia/)).toBeInTheDocument()
    app.unmount()
    const history = open(`/analisis/${report.id}/evolucion/Plaquetas`)
    expect(await screen.findByText('1.250.000', { selector: 'span' })).toBeInTheDocument()
    history.unmount()
    const edit = open(`/analisis/${report.id}/editar`)
    const line = await findButton(/^Plaquetas/)
    expect(line).toHaveTextContent('1.250.000 /mm³')
    await edit.user.click(line)
    expect(field('Valor')).toHaveValue('1250000')
  })

  test('an unresolved 6.500 is shown as is and still blocks saving', async () => {
    const app = open('/analisis/nuevo')
    await setDay('2026-12-14')
    await app.user.click(await findButton('Agregar resultado'))
    await app.user.type(field('Nombre'), 'Recuento')
    await app.user.type(field('Valor'), '6.500')
    await app.user.click(button('Guardar'))
    pause()
    expect(button(/^Recuento/)).toHaveTextContent('6.500')
    await app.user.click(button('Revisar y guardar'))
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(await stored()).toHaveLength(0)
  })
})

describe('copied ranges left after unchecking, and numbers to clarify', () => {
  const REF = REFERENCE
  const previous = () => saveOne([glucose('90'), row('Urea', '30', { unit: 'mg/dL', refText: '10 a 50' })], { day: '2026-06-02' })

  /** Copy from the same lab, completes "Glucosa" (with its own reference in "Urea") and unchecks. */
  const untick = async () => {
    await previous()
    const app = open('/analisis/nuevo')
    await app.user.type(await screen.findByLabelText('Laboratorio'), 'Ejemplo Norte')
    await app.user.click(screen.getByRole('checkbox'))
    await app.user.click(button(/^Glucosa/))
    await app.user.type(field('Valor'), '95')
    await app.user.click(button('Guardar'))
    pause()
    await app.user.click(button(/^Urea/))
    await app.user.clear(field(REF))
    await app.user.type(field(REF), 'hasta 45')
    await app.user.click(button('Guardar'))
    pause()
    await app.user.click(screen.getByRole('checkbox'))
    await waitFor(async () => expect((await draftRows()).map((r) => r.name)).toEqual(['Glucosa', 'Urea']))
    return app
  }
  const ranges = async () => (await draftRows()).map((r) => [r.name, r.unit, r.refText])
  const CLEARED = [['Glucosa', undefined, undefined], ['Urea', undefined, 'hasta 45']]
  const toSouth = async (app: ReturnType<typeof open>) => {
    await app.user.clear(field('Laboratorio'))
    await app.user.type(field('Laboratorio'), 'Ejemplo Sur')
    await app.user.tab()
  }

  test('unchecking and changing lab empties what was copied, warns and keeps what was typed', async () => {
    const app = await untick()
    await toSouth(app)
    await waitFor(async () => expect(await ranges()).toEqual(CLEARED))
    expect(screen.getByRole('alert')).toHaveTextContent('vacié las unidades y los rangos copiados de 2 renglones')
  })

  test('also applies after closing and resuming the draft', async () => {
    const first = await untick()
    first.unmount()
    const app = open('/analisis/nuevo')
    await screen.findByLabelText('Laboratorio')
    await findButton(/^Glucosa/)
    await toSouth(app)
    await waitFor(async () => expect(await ranges()).toEqual(CLEARED))
  })

  test('unchecking, changing lab and checking again neither repeats nor leaves ranges from the other lab', async () => {
    await repos.labs.save(labData({ day: '2026-03-01', lab: 'Ejemplo Sur', results: [row('Glucosa', '80', { unit: 'mmol/L', refText: '3,9 a 6,1' })] }))
    const app = await untick()
    await toSouth(app)
    await app.user.click(screen.getByRole('checkbox'))
    await waitFor(async () => expect((await draftRows()).map((r) => r.name)).toEqual(['Glucosa', 'Urea']))
    expect(await ranges()).toEqual(CLEARED)
  })

  test('checking again without changing lab does not forget that what remained was copied', async () => {
    const app = await untick()
    await app.user.click(screen.getByRole('checkbox'))
    await toSouth(app)
    await waitFor(async () => expect(await ranges()).toEqual(CLEARED))
  })

  test.each([['the value', '6.500', ''], ['the reference', '90', '4.000 a 10.000']])('the row says a number in %s still needs clarifying', async (_, value, ref) => {
    const app = open('/analisis/nuevo')
    await app.user.click(await findButton('Agregar resultado'))
    await app.user.type(field('Nombre'), 'Recuento')
    await app.user.type(field('Valor'), value)
    if (ref) await app.user.type(field(REF), ref)
    await app.user.click(button('Guardar'))
    pause()
    expect(button(/^Recuento/)).toHaveTextContent('Falta aclarar el número')
    await app.user.click(button(/^Recuento/))
    await app.user.clear(field('Valor'))
    await app.user.type(field('Valor'), '6500')
    if (ref) await app.user.clear(field(REF))
    await app.user.click(button('Guardar'))
    expect(button(/^Recuento/)).not.toHaveTextContent('Falta aclarar el número')
  })
})
