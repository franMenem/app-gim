import { expect, test, type Page } from '@playwright/test'
import { execFileSync, type ChildProcess } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { DOUBLE_TAP_MS } from '../src/lib/touch'
import { closeDevices, count, Device, enterAs, kill, noSideScroll, rows, sized, startApi, uploaded } from './support'

/*
 * A lab report end to end: 40 rows entered by hand, the app closed halfway, saved offline, compared
 * with the previous one and deleted until the database keeps no value at all. All data is made up.
 * Its own ports (the setup is in `support.ts`).
 */
test.setTimeout(180_000)

const API_PORT = 8410
const API = `http://127.0.0.1:${API_PORT}`
const LAB = 'Laboratorio Ejemplo Norte'
const REFERENCE = 'Referencia del laboratorio (copiala tal cual)'
const ROWS = 40

let api: ChildProcess | undefined

test.afterEach(async () => {
  await closeDevices()
  await kill(api)
})

/** What the server database stores for each lab report, deleted or not. */
function serverRows(url: string): Array<Record<string, unknown>> {
  const query = `
import json, sys, psycopg
from psycopg.rows import dict_row
with psycopg.connect(sys.argv[1], row_factory=dict_row) as conn:
    print(json.dumps(conn.execute("select day, lab, note, source, results, deleted_at from lab_reports order by created_at").fetchall(), default=str))
`
  return JSON.parse(execFileSync('uv', ['run', 'python', '-c', query, url], { encoding: 'utf8' }))
}

/** Right after a bottom sheet closes, the tap that arrives as part of the same gesture is ignored. */
const afterSheet = (page: Page) => page.waitForTimeout(DOUBLE_TAP_MS)

async function fillRow(page: Page, fields: Record<string, string>): Promise<void> {
  await page.getByRole('button', { name: 'Agregar resultado' }).click()
  for (const [label, value] of Object.entries(fields)) await page.getByLabel(label, { exact: true }).fill(value)
  await page.getByRole('button', { name: 'Guardar', exact: true }).click()
}

async function start(page: Page, day: string, lab = LAB): Promise<void> {
  await page.getByRole('button', { name: 'Cargar a mano' }).click()
  await page.getByLabel('Fecha de extracción').fill(day)
  await page.getByLabel('Laboratorio', { exact: true }).fill(lab)
}

const openList = async (page: Page) => {
  await page.goto('/cuenta')
  await page.getByRole('button', { name: 'Análisis', exact: true }).click()
}

const name = (i: number) => `Analito ${String(i).padStart(2, '0')}`
const glucose = (value: string) => ({ Nombre: 'Glucosa', Valor: value, Unidad: 'mg/dL', [REFERENCE]: '70 a 110' })

test('40 renglones, cerrar a la mitad, guardar sin señal, comparar y borrar sin que quede nada', async ({ browser }, info) => {
  const urlFile = info.outputPath('base.txt')
  api = await startApi(API_PORT, { URL_FILE: urlFile })
  const url = readFileSync(urlFile, 'utf8')
  const iphone = await Device.open(browser, 'iphone', 4410, API, undefined, sized(390, 664))
  await enterAs(iphone.page, 'duenia')

  await openList(iphone.page)
  await expect(iphone.page.getByText('Todavía no cargaste ningún análisis.')).toBeVisible()
  await start(iphone.page, '2026-06-02')
  await fillRow(iphone.page, glucose('100'))
  await afterSheet(iphone.page)
  await iphone.page.getByRole('button', { name: 'Revisar y guardar' }).click()
  await expect(iphone.page.getByRole('heading', { name: 'Análisis del 02/06/2026' })).toBeVisible()

  await openList(iphone.page)
  await start(iphone.page, '2026-12-14')
  await fillRow(iphone.page, glucose('112'))
  for (let i = 2; i <= 20; i++) await fillRow(iphone.page, { Nombre: name(i), Valor: String(i), [REFERENCE]: 'hasta 50' })
  // row 21 is left half written and the app is closed
  await iphone.page.getByRole('button', { name: 'Agregar resultado' }).click()
  await iphone.page.getByLabel('Nombre', { exact: true }).pressSequentially('Anali')
  await expect.poll(async () => JSON.parse(String((await rows(iphone.page, 'meta')).find((m) => m.key === 'labDraft')?.value ?? '{}')).results?.[20]?.name).toBe('Anali')
  const context = iphone.page.context()
  await iphone.page.close()
  iphone.page = await context.newPage()

  await openList(iphone.page)
  await expect(iphone.page.getByText('Tenés una carga sin terminar')).toBeVisible()
  await iphone.page.getByRole('button', { name: 'Seguir' }).click()
  await expect(iphone.page.getByLabel('Laboratorio', { exact: true })).toHaveValue(LAB)
  await iphone.page.getByRole('button', { name: /^Anali Sangre/ }).click()
  await iphone.page.getByLabel('Nombre', { exact: true }).fill(name(21))
  await iphone.page.getByLabel('Valor', { exact: true }).fill('21')
  await iphone.page.getByLabel(REFERENCE).fill('hasta 50')
  await iphone.page.getByRole('button', { name: 'Guardar', exact: true }).click()
  for (let i = 22; i < ROWS; i++) await fillRow(iphone.page, { Nombre: name(i), Valor: String(i), [REFERENCE]: 'hasta 50' })
  await iphone.page.getByRole('button', { name: 'Agregar resultado' }).click()
  // with 39 rows behind, every keystroke redraws and saves the draft: it has to stay smooth
  const began = Date.now()
  await iphone.page.getByLabel('Nombre', { exact: true }).pressSequentially(name(ROWS))
  const perKey = (Date.now() - began) / name(ROWS).length
  info.annotations.push({ type: 'ms por tecla con 40 renglones', description: perKey.toFixed(0) })
  console.log(`ms por tecla con 40 renglones: ${perKey.toFixed(0)}`)
  expect(perKey).toBeLessThan(150)
  await iphone.page.getByLabel('Valor', { exact: true }).fill('5')
  await iphone.page.getByRole('button', { name: 'Guardar', exact: true }).click()
  await noSideScroll(iphone.page, 'carga')

  await iphone.offline()
  await afterSheet(iphone.page)
  await iphone.page.getByRole('button', { name: 'Revisar y guardar' }).click()
  await expect(iphone.page.getByRole('heading', { name: 'Análisis del 14/12/2026' })).toBeVisible()
  await expect(iphone.page.getByText('40 resultados · 1 fuera de rango · 0 para comparar vos')).toBeVisible()
  await expect(iphone.page.getByText('Antes: 100 (02/06/2026) · +12 · Antes estaba dentro del rango')).toBeVisible()
  await noSideScroll(iphone.page, 'detalle')
  expect(await count(iphone.page, 'labReports')).toBe(2)
  expect(serverRows(url)).toHaveLength(1)

  await iphone.online()
  await iphone.page.goto('/cuenta')
  await iphone.page.getByRole('button', { name: 'Sincronizar ahora' }).click()
  await uploaded(iphone.page)
  const saved = serverRows(url)
  expect(saved).toHaveLength(2)
  expect(saved[1]).toMatchObject({ day: '2026-12-14', lab: LAB, source: 'manual', deleted_at: null })
  expect(saved[1].results).toHaveLength(ROWS)

  await openList(iphone.page)
  await iphone.page.getByRole('link', { name: /14\/12\/2026/ }).click()
  await iphone.page.getByRole('button', { name: 'Borrar', exact: true }).click()
  await iphone.page.waitForTimeout(DOUBLE_TAP_MS)
  await iphone.page.getByRole('dialog').getByRole('button', { name: 'Borrar', exact: true }).click()
  await expect(iphone.page.getByRole('link', { name: /02\/06\/2026/ })).toBeVisible()
  await expect(iphone.page.getByRole('link', { name: /14\/12\/2026/ })).toHaveCount(0)
  await uploaded(iphone.page)
  await expect.poll(() => serverRows(url)[1].deleted_at).not.toBeNull()
  expect(serverRows(url)[1]).toMatchObject({ day: null, lab: null, note: null, source: null, results: null })
  // the other one stays whole
  expect(serverRows(url)[0].results).toHaveLength(1)
  expect(await rows(iphone.page, 'meta')).not.toContainEqual(expect.objectContaining({ key: 'labDraft' }))

  // on another device the deletion arrives without values
  const computer = await Device.open(browser, 'computer', 4411, API)
  await enterAs(computer.page, 'duenia')
  expect((await rows(computer.page, 'labReports')).map((r) => r.day)).toEqual(['2026-06-02'])
})

/** A whole lab report entered by hand, from "Cuenta". */
async function loadReport(page: Page, day: string, lab: string, results: Array<Record<string, string>>): Promise<void> {
  await openList(page)
  await start(page, day, lab)
  for (const fields of results) await fillRow(page, fields)
  await afterSheet(page)
  await page.getByRole('button', { name: 'Revisar y guardar' }).click()
  await expect(page.getByRole('heading', { level: 1, name: `Análisis del ${day.split('-').reverse().join('/')}` })).toBeVisible()
}

test('dos laboratorios con unidades distintas se ven juntos, y las preguntas se copian', async ({ browser }, info) => {
  const urlFile = info.outputPath('base.txt')
  api = await startApi(API_PORT, { URL_FILE: urlFile })
  const url = readFileSync(urlFile, 'utf8')
  const iphone = await Device.open(browser, 'iphone', 4410, API, undefined, sized(390, 664))
  // the clipboard of this headless WebKit cannot be read: what the app sends is recorded
  await iphone.page.context().addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (text: string) => void localStorage.setItem('copiado', text) } })
  })
  await enterAs(iphone.page, 'duenia')

  const vitamin = (value: string, unit: string, range: string) => ({ Nombre: 'Vitamina D (25-OH)', Valor: value, Unidad: unit, [REFERENCE]: range })
  await loadReport(iphone.page, '2026-08-20', 'Laboratorio Ejemplo Sur', [vitamin('70', 'nmol/L', '75 a 250')])
  await loadReport(iphone.page, '2026-12-14', LAB, [vitamin('25', 'ng/mL', '30 a 100'), glucose('104')])
  await expect(iphone.page.getByText('= 28 ng/mL, calculado por la app')).toBeVisible()
  await noSideScroll(iphone.page, 'detalle')

  await iphone.page.getByRole('link', { name: /Vitamina D/ }).click()
  await expect(iphone.page.getByRole('img', { name: /20\/08\/2026: 28, Laboratorio Ejemplo Sur.*14\/12\/2026: 25, Laboratorio Ejemplo Norte/ })).toBeVisible()
  await expect(iphone.page.getByTestId('point')).toHaveCount(2)
  await expect(iphone.page.getByTestId('link')).toHaveCount(0)
  await expect(iphone.page.getByText('Son laboratorios distintos: pueden medir distinto.')).toBeVisible()
  await expect(iphone.page.getByText('Ref. 75 a 250')).toBeVisible()
  await noSideScroll(iphone.page, 'evolución')

  await iphone.page.getByRole('link', { name: 'Volver al análisis' }).click()
  await iphone.page.getByRole('button', { name: 'Para la consulta' }).click()
  // the button is at the very bottom: the screen has to open from the top
  await expect(iphone.page.getByRole('heading', { name: 'Para la consulta' })).toBeInViewport()
  await iphone.page.getByRole('checkbox', { name: /Hace falta repetir/ }).uncheck()
  await iphone.page.getByLabel('Tu pregunta').fill('¿Puedo entrenar igual?')
  await iphone.page.getByRole('button', { name: 'Copiar' }).click()
  await expect(iphone.page.getByText('Preguntas copiadas.')).toBeVisible()
  expect(await iphone.page.evaluate(() => localStorage.getItem('copiado'))).toBe([
    '- ¿Qué significa en mi caso que Vitamina D (25-OH) esté por debajo del rango de este laboratorio?',
    '- ¿Algo que tomo o que hice antes de la extracción pudo influir?',
    '- ¿Puedo entrenar igual?',
  ].join('\n'))
  await noSideScroll(iphone.page, 'consulta')

  // the user's own question is the lab report's note, and it reaches the server
  await iphone.page.goto('/cuenta')
  await iphone.page.getByRole('button', { name: 'Sincronizar ahora' }).click()
  await uploaded(iphone.page)
  await expect.poll(() => serverRows(url)[1]?.note).toBe('¿Puedo entrenar igual?')

  // the question is changed in another tab while it is being typed in this one: not even the back gesture leaves
  // without asking
  await openList(iphone.page)
  await iphone.page.getByRole('link', { name: /14\/12\/2026/ }).click()
  await iphone.page.getByRole('button', { name: 'Para la consulta' }).click()
  const other = await iphone.page.context().newPage()
  await other.goto(iphone.page.url())
  await other.getByLabel('Tu pregunta').fill('La del otro')
  await iphone.page.getByLabel('Tu pregunta').fill('La mía')
  await expect(iphone.page.getByText('Este análisis cambió en otro teléfono')).toBeVisible()
  await other.close()
  const asked = iphone.page.getByRole('dialog', { name: 'Antes de salir' })
  await iphone.page.goBack()
  await expect(asked).toBeVisible()
  await expect(iphone.page).toHaveURL(/\/consulta$/)
  await asked.getByRole('button', { name: 'Seguir acá' }).click()
  await iphone.page.getByRole('link', { name: 'Volver al análisis' }).click()
  await asked.getByRole('button', { name: 'Guardar la mía y salir' }).click()
  await expect(iphone.page).toHaveURL(/\/analisis\/[^/]+$/)
  await expect(iphone.page.getByText('La mía')).toBeVisible()
  // no extra entries: a single step back leads to the list
  await iphone.page.goBack()
  await expect(iphone.page).toHaveURL(/\/analisis$/)

  // long axis ticks, with the real fonts: nothing ends up outside the drawing nor a value on top of the axis
  const platelets = (value: string) => ({ Nombre: 'Plaquetas', Valor: value, Unidad: '/mm³', [REFERENCE]: '150000 a 400000' })
  await loadReport(iphone.page, '2026-03-02', LAB, [platelets('250000')])
  await loadReport(iphone.page, '2026-12-20', LAB, [platelets('1250000')])
  await iphone.page.getByRole('link', { name: /Plaquetas/ }).click()
  await expect(iphone.page.getByTestId('point')).toHaveCount(2)
  expect(await outsideChart(iphone.page)).toEqual([])
})

/** What in the chart ends up outside the SVG, or a value that covers the axis ticks. */
function outsideChart(page: Page): Promise<string[]> {
  return page.getByRole('img', { name: /^Gráfico de/ }).evaluate(async (svg: Element) => {
    await document.fonts.ready
    const view = (svg as SVGSVGElement).viewBox.baseVal
    const grid = Number(svg.querySelector('line')!.getAttribute('x1'))
    return Array.from(svg.querySelectorAll<SVGGraphicsElement>('text, circle, path, rect')).flatMap((node) => {
      const box = node.getBBox()
      const out = box.x < 0 || box.y < 0 || box.x + box.width > view.width || box.y + box.height > view.height
      const onAxis = node.getAttribute('font-weight') === '700' && box.x < grid
      return out || onAxis ? [`${node.textContent || node.nodeName} ${Math.round(box.x)} ${Math.round(box.width)}`] : []
    })
  })
}
