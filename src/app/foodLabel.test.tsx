import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import * as session from '../data/accounts/session'
import { db } from '../data/db'
import { prepareLabelPhoto, toBase64 } from '../lib/labelPhoto'
import { renderApp } from '../test/renderApp'
import { repos, resetDb } from '../test/renderScreen'

/* Leer una etiqueta con una foto, con la app entera. El achicado y el servidor son de mentira; los datos, inventados. */

vi.mock('../lib/labelPhoto', () => ({ prepareLabelPhoto: vi.fn(), toBase64: vi.fn(), PhotoError: class extends Error {} }))

const TODAY = '2026-03-10'
const NEW = `/comida/alimento?dia=${TODAY}&comida=cena`
const READ = 'Leer la etiqueta con una foto'
const AGAIN = 'Sacar otra foto'
const NOTICE = 'La foto se manda a Anthropic para leerla. Sacale solo a la etiqueta.'
const READING = 'Leyendo la etiqueta…'
const DONE = 'Leído de la foto. Comparalo con el paquete antes de guardar.'
const MISMATCH = 'Estos números no cierran. Revisalos con el paquete.'
const UNREAD = 'No se leyó'
const OFFLINE = 'Sin señal. Cargala a mano.'
const owner = { account: { id: 'a1', username: 'ana', isOwner: true } }

const result = (over: object = {}) => ({
  name: 'Galletitas de ejemplo', basis: 'portion', measure: 'g', portion: 30, kcal: 135, protein: 2, mismatch: false, ...over,
})
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
/** Los pedidos de lectura; el resto (la sincronización) falla. */
const asked = vi.fn<(body: unknown) => void>()
const answer = vi.fn<() => Promise<Response>>()

beforeEach(async () => {
  await resetDb()
  localStorage.clear()
  await db.meta.put({ key: 'lastSyncAt', value: new Date(2026, 2, 10, 8).toISOString() })
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 2, 10, 12, 0))
  vi.resetAllMocks()
  vi.mocked(prepareLabelPhoto).mockResolvedValue(new Blob(['jpeg'], { type: 'image/jpeg' }))
  vi.mocked(toBase64).mockResolvedValue('en-base64')
  answer.mockImplementation(async () => json(result()))
  let photos = 0
  URL.createObjectURL = () => `blob:${++photos}`
  URL.revokeObjectURL = () => {}
  vi.stubGlobal('fetch', vi.fn(async (input: unknown, init?: RequestInit) => {
    if (String(input) !== '/api/food-ai/label') throw new TypeError('sin red')
    asked(JSON.parse(String(init?.body)))
    return answer()
  }))
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const field = (name: string | RegExp) => screen.getByRole('textbox', { name }) as HTMLInputElement
const name = () => field('Nombre')
const portion = () => field(/^Tamaño de la porción/)
const kcal = () => field(/^Calorías/)
const protein = () => field(/^Proteínas/)
const values = () => [name().value, portion().value, kcal().value, protein().value]
const button = (label: string) => screen.getByRole('button', { name: label })
const query = (label: string) => screen.queryByRole('button', { name: label })
const status = () => screen.getAllByRole('status').map((e) => e.textContent).join('')
const fileInput = () => document.querySelector('input[type="file"]') as HTMLInputElement
const file = new File(['x'], 'foto.jpg', { type: 'image/jpeg' })
const photo = () => fireEvent.change(fileInput(), { target: { files: [file] } })
const settle = () => act(() => new Promise<void>((done) => setTimeout(done, 30)))
const read = () => screen.findByText(DONE)

/** Cada respuesta queda en camino hasta que la prueba la manda. */
function held() {
  const send: Array<(response: Response) => void> = []
  answer.mockImplementation(() => new Promise<Response>((done) => void send.push(done)))
  return send
}

async function open(path = NEW, cloud: Parameters<typeof renderApp>[1] = owner) {
  const app = renderApp(path, cloud)
  await screen.findByRole('textbox', { name: 'Nombre' })
  return app
}

test('la cuenta común no ve el botón ni el aviso', async () => {
  await open(NEW, {})
  expect(query(READ)).toBeNull()
  expect(screen.queryByText(NOTICE)).toBeNull()
  expect(fileInput()).toBeNull()
})

test('está al crear y al editar, desde Comida y desde la dieta, con código y sin él', async () => {
  const saved = await repos.food.saveCustomFood({ name: 'Turroncito', basis: 'portion', kcal: 132, portionGrams: 30, measure: 'g' })
  const dietId = await repos.diet.create()
  const paths = [
    NEW,
    `/comida/alimento/${saved.id}?dia=${TODAY}&comida=cena`,
    `/comida/dieta/alimento?dieta=${dietId}&comida=cena&opcion=new`,
    `/comida/dieta/alimento/${saved.id}?dieta=${dietId}&comida=cena&opcion=new`,
    { pathname: '/comida/alimento', search: `?dia=${TODAY}&comida=cena`, state: { pasos: 1, codigo: '7790000000010' } },
  ]
  for (const path of paths) {
    const app = renderApp(path, owner)
    expect(await screen.findByRole('button', { name: READ })).toBeVisible()
    expect(screen.getByText(NOTICE)).toBeVisible()
    app.unmount()
  }
})

test('mientras lee muestra la foto y Cancelar, sin formulario; el pedido lleva la foto en base64', async () => {
  held()
  await open()
  photo()
  expect(await screen.findByRole('img', { name: 'Foto de la etiqueta' })).toBeVisible()
  expect(status()).toBe(READING)
  expect(button('Cancelar')).toBeVisible()
  // jsdom no carga las clases: se mira la que lo oculta
  expect(name().closest('form')).toHaveClass('hidden')
  expect(name().closest('form')).not.toHaveClass('flex')
  expect(query(READ)).toBeNull()
  await waitFor(() => expect(asked.mock.calls).toEqual([[{ image: 'en-base64' }]]))
  expect(prepareLabelPhoto).toHaveBeenCalledWith(file)
})

test('cancelar deja el formulario como estaba y la respuesta tardía se ignora', async () => {
  const send = held()
  const { user } = await open()
  await user.type(name(), 'Mío')
  await user.type(kcal(), '10')
  photo()
  await waitFor(() => expect(send).toHaveLength(1))
  await user.click(button('Cancelar'))
  expect(values()).toEqual(['Mío', '', '10', ''])
  expect(status()).toBe('')
  send[0](json(result()))
  await settle()
  expect(values()).toEqual(['Mío', '', '10', ''])
  expect(screen.queryByText(DONE)).toBeNull()
  expect(button(READ)).toBeEnabled()
})

test('cancelar y sacar otra: la respuesta vieja no pisa la nueva', async () => {
  const send = held()
  const { user } = await open()
  photo()
  await waitFor(() => expect(send).toHaveLength(1))
  await user.click(button('Cancelar'))
  photo()
  await waitFor(() => expect(send).toHaveLength(2))
  send[1](json(result({ kcal: 200 })))
  await read()
  send[0](json(result({ kcal: 999 })))
  await settle()
  expect(kcal().value).toBe('200')
})

describe('una lectura correcta', () => {
  test('reemplaza los cinco datos y deja el nombre escrito', async () => {
    answer.mockImplementation(async () => json(result({ basis: 'hundred', measure: 'ml', portion: 200, kcal: 45, protein: 3.5 })))
    const { user } = await open()
    await user.type(name(), 'Mi leche')
    await user.type(protein(), '9')
    photo()
    await read()
    expect(values()).toEqual(['Mi leche', '200', '45', '3,5'])
    expect(button('Cada 100 ml')).toHaveAttribute('aria-pressed', 'true')
    expect(button('Líquido (ml)')).toHaveAttribute('aria-pressed', 'true')
    expect(button(AGAIN)).toBeEnabled()
    expect(screen.queryByText(UNREAD)).toBeNull()
    expect(screen.queryByText(MISMATCH)).toBeNull()
  })

  test("lo no leído queda vacío con 'No se leyó', que se va al escribir", async () => {
    answer.mockImplementation(async () => json(result({ protein: null })))
    const { user } = await open()
    await user.type(protein(), '9')
    photo()
    await read()
    expect(protein().value).toBe('')
    expect(screen.getAllByText(UNREAD)).toHaveLength(1)
    expect(protein()).toHaveAccessibleDescription(UNREAD)
    await user.type(protein(), '4')
    await user.clear(protein())
    expect(screen.queryByText(UNREAD)).toBeNull()
  })

  test("el aviso de 'no cierran' aparece solo con mismatch", async () => {
    answer.mockImplementation(async () => json(result({ mismatch: true })))
    await open()
    photo()
    await read()
    expect(screen.getByText(MISMATCH)).toBeVisible()
  })

  test('la foto se agranda y se achica', async () => {
    const { user } = await open()
    photo()
    await read()
    await user.click(button('Agrandar la foto'))
    await user.click(button('Achicar la foto'))
    expect(button('Agrandar la foto')).toBeVisible()
  })

  test('si después falla otra foto, la anterior y sus avisos quedan', async () => {
    answer.mockImplementationOnce(async () => json(result({ mismatch: true })))
    answer.mockImplementationOnce(async () => json({ code: 'read_failed' }, 502))
    await open()
    photo()
    await read()
    const shown = screen.getByRole('img', { name: 'Foto de la etiqueta' }).getAttribute('src')
    photo()
    await screen.findByText('No se pudo leer la foto. Probá de nuevo o cargala a mano.')
    expect(screen.getByText(DONE)).toBeVisible()
    expect(screen.getByText(MISMATCH)).toBeVisible()
    expect(screen.getByRole('img', { name: 'Foto de la etiqueta' })).toBeVisible()
    expect(shown).toBeTruthy()
    expect(button(AGAIN)).toBeEnabled()
    expect(kcal().value).toBe('135')
  })
})

test.each([
  ['unreadable', 422, 'No pudimos leer la tabla. Probá con más luz y de frente, o cargala a mano.'],
  ['month_cap', 429, 'Llegaste al tope de este mes. Cargala a mano.'],
  ['unavailable', 503, 'La lectura de fotos no está disponible. Cargala a mano.'],
  ['read_failed', 502, 'No se pudo leer la foto. Probá de nuevo o cargala a mano.'],
  ['no_access', 401, 'Poné tu contraseña para seguir sincronizando.'],
])('%s: se dice y lo escrito queda', async (code, http, text) => {
  answer.mockImplementation(async () => json({ code }, http))
  const app = await open()
  await app.user.type(name(), 'Mío')
  await app.user.type(kcal(), '10')
  photo()
  await waitFor(() => expect(status()).toBe(text))
  expect(values()).toEqual(['Mío', '', '10', ''])
  expect(app.location()).toBe(NEW)
  if (code === 'month_cap') expect(button(READ)).toBeDisabled()
  else expect(button(READ)).toBeEnabled()
})

test('una foto que no se puede usar no se manda', async () => {
  vi.mocked(prepareLabelPhoto).mockRejectedValue(new Error('rota'))
  await open()
  photo()
  await waitFor(() => expect(status()).toBe('No se pudo leer la foto. Probá de nuevo o cargala a mano.'))
  expect(asked).not.toHaveBeenCalled()
})

test('sin señal el botón se apaga y vuelve con la señal', async () => {
  await open()
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  act(() => void window.dispatchEvent(new Event('offline')))
  expect(button(READ)).toBeDisabled()
  expect(status()).toBe(OFFLINE)
  online.mockReturnValue(true)
  act(() => void window.dispatchEvent(new Event('online')))
  expect(button(READ)).toBeEnabled()
  expect(status()).toBe('')
})

test('no se guarda nada hasta tocar Guardar; después, se guarda lo leído', async () => {
  const { user } = await open()
  photo()
  await read()
  expect(await db.customFoods.toArray()).toEqual([])
  await user.click(button('Guardar'))
  await waitFor(async () => expect(await db.customFoods.toArray()).toMatchObject([
    { name: 'Galletitas de ejemplo', basis: 'portion', portionGrams: 30, kcal: 135, protein: 2, measure: 'g' },
  ]))
})

test('con código, guarda como ean:', async () => {
  const { user } = await open({ pathname: '/comida/alimento', search: `?dia=${TODAY}&comida=cena`, state: { pasos: 1, codigo: '7790000000010' } } as never)
  expect(screen.getByText('Código 7790000000010')).toBeVisible()
  photo()
  await read()
  await user.click(button('Guardar'))
  await waitFor(async () => expect((await db.customFoods.toArray()).map((f) => f.id)).toEqual(['ean:7790000000010']))
})

test('elegir dos veces la misma foto manda dos pedidos', async () => {
  await open()
  photo()
  await read()
  expect(fileInput().value).toBe('')
  photo()
  await waitFor(() => expect(asked).toHaveBeenCalledTimes(2))
  await read()
})

test('salir leyendo no rompe ni navega', async () => {
  const send = held()
  const app = await open()
  const errors = vi.spyOn(console, 'error')
  const expired = vi.spyOn(session, 'noticeNoAccess')
  photo()
  await waitFor(() => expect(send).toHaveLength(1))
  await app.go('/comida')
  // un 401: si la lectura siguiera viva, avisaría que la sesión venció
  send[0](json({ code: 'no_access' }, 401))
  await settle()
  expect(expired).not.toHaveBeenCalled()
  expect(app.location()).toBe('/comida')
  expect(errors).not.toHaveBeenCalled()
})
