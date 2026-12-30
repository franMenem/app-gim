import { expect, test, type Page } from '@playwright/test'
import { execFileSync, type ChildProcess } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { DOUBLE_TAP_MS } from '../src/lib/touch'
import { closeDevices, count, Device, enterAs, kill, noSideScroll, rows, sized, startApi, uploaded } from './apoyo'

/*
 * Un análisis de punta a punta: 40 renglones cargados a mano, la app cerrada a la mitad, guardado sin señal, comparado
 * con el anterior y borrado hasta que la base no conserva ningún valor. Todos los datos son inventados.
 * Puertos propios (cómo se arma, en `apoyo.ts`).
 */
test.setTimeout(180_000)

const API_PORT = 8390
const API = `http://127.0.0.1:${API_PORT}`
const LAB = 'Laboratorio Ejemplo Norte'
const REFERENCE = 'Referencia del laboratorio (copiala tal cual)'
const ROWS = 40

let api: ChildProcess | undefined

test.afterEach(async () => {
  await closeDevices()
  await kill(api)
})

/** Lo que guarda la base del servidor de cada análisis, borrado o no. */
function serverRows(url: string): Array<Record<string, unknown>> {
  const query = `
import json, sys, psycopg
from psycopg.rows import dict_row
with psycopg.connect(sys.argv[1], row_factory=dict_row) as conn:
    print(json.dumps(conn.execute("select day, lab, note, source, results, deleted_at from lab_reports order by created_at").fetchall(), default=str))
`
  return JSON.parse(execFileSync('uv', ['run', 'python', '-c', query, url], { encoding: 'utf8' }))
}

/** Recién cerrada una hoja, se ignora el toque que llega como parte del mismo gesto. */
const afterSheet = (page: Page) => page.waitForTimeout(DOUBLE_TAP_MS)

async function fillRow(page: Page, fields: Record<string, string>): Promise<void> {
  await page.getByRole('button', { name: 'Agregar resultado' }).click()
  for (const [label, value] of Object.entries(fields)) await page.getByLabel(label, { exact: true }).fill(value)
  await page.getByRole('button', { name: 'Guardar', exact: true }).click()
}

async function start(page: Page, day: string): Promise<void> {
  await page.getByRole('button', { name: 'Cargar un análisis' }).click()
  await page.getByLabel('Fecha de extracción').fill(day)
  await page.getByLabel('Laboratorio', { exact: true }).fill(LAB)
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
  const iphone = await Device.open(browser, 'iphone', 4390, API, undefined, sized(390, 664))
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
  // el renglón 21 queda a medio escribir y la app se cierra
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
  // con 39 renglones atrás, cada tecla redibuja y guarda el borrador: tiene que seguir fluido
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
  // el otro queda entero
  expect(serverRows(url)[0].results).toHaveLength(1)
  expect(await rows(iphone.page, 'meta')).not.toContainEqual(expect.objectContaining({ key: 'labDraft' }))

  // en otro dispositivo el borrado llega sin valores
  const compu = await Device.open(browser, 'compu', 4391, API)
  await enterAs(compu.page, 'duenia')
  expect((await rows(compu.page, 'labReports')).map((r) => r.day)).toEqual(['2026-06-02'])
})
