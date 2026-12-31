import { expect, test, type Page } from '@playwright/test'
import type { ChildProcess } from 'node:child_process'
import { closeDevices, Device, enterAs, importRoutine, kill, noSideScroll, sized, startApi } from './support'

/*
 * El selector "Superserie" con nombres largos (datos inventados). Cómo se arma, en `support.ts`. Puertos propios.
 */
test.describe.configure({ mode: 'serial' })
test.setTimeout(90_000)

const API_PORT = 8390

/** Dos grupos de nombres que empiezan y terminan igual: cortados, los distingue la clave. */
const names = [
  ['Sentadilla con pausa larga en el banco bajo', 'A'],
  ['Sentadilla con salto alto sobre el banco bajo', 'A'],
  ['Sentadilla con bajada lenta hasta el banco bajo', 'B'],
  ['Sentadilla con dos rebotes antes del banco bajo', 'B'],
]
const ROUTINE = {
  name: 'bancos.csv',
  mimeType: 'text/csv',
  buffer: Buffer.from(
    `dia,bloque,ejercicio,series,reps,grupo\n${names.map(([name, group]) => `Lunes,Fuerza,${name},3,8,${group}`).join('\n')}\nLunes,Fuerza,Plancha,3,30 s,\n`,
  ),
}
const FULL = `Superserie B (con ${names[2][0]} y ${names[3][0]})`

let api: ChildProcess | undefined

test.beforeEach(async () => {
  api = await startApi(API_PORT)
})

test.afterEach(async () => {
  await closeDevices()
  await kill(api)
})

async function edit(page: Page, name: string): Promise<void> {
  await page.goto('/rutina')
  await page.getByRole('button', { name: 'Editar', exact: true }).click()
  await page.getByRole('link', { name: `Editar ${name}` }).click()
}

for (const width of [390, 320]) {
  test(`superserie con grupos de nombres largos, nada se desborda, a ${width} px`, async ({ browser }, info) => {
    const { page } = await Device.open(browser, 'iphone', 4390, `http://127.0.0.1:${API_PORT}`, undefined, sized(width, 640))
    await enterAs(page, 'duenia')
    await importRoutine(page, ROUTINE)
    await edit(page, 'Plancha')

    const select = page.getByRole('combobox', { name: 'Superserie' })
    await expect(select).toBeVisible()
    const options = await select.locator('option').allTextContents()
    expect(options).toHaveLength(4)
    expect(new Set(options).size).toBe(options.length)
    for (const option of options) expect(Array.from(option).length, option).toBeLessThanOrEqual(32)
    await noSideScroll(page)

    await select.selectOption('group:B')
    await expect(page.getByText(FULL, { exact: true })).toBeVisible()
    await noSideScroll(page)
    // el anillo de foco entra entero: nada de lo que envuelve al selector lo recorta
    expect(await select.evaluate((el) => {
      const clipped: string[] = []
      for (let node = el.parentElement; node; node = node.parentElement) {
        if (getComputedStyle(node).overflowX !== 'visible') clipped.push(node.tagName)
      }
      return clipped
    })).toEqual([])
    await select.scrollIntoViewIfNeeded()
    await page.screenshot({ path: info.outputPath(`superserie-${width}.png`) })

    await page.getByRole('button', { name: 'Guardar cambios' }).click()
    await expect(page).toHaveURL(/\/rutina$/)
    await edit(page, 'Plancha')
    await expect(select).toHaveValue('group:B')
  })
}
