import { expect, test } from 'vitest'

// Safari entiende lookbehind recién desde la 16.4: en un iPhone anterior el módulo no carga y la app no abre
const sources = import.meta.glob(['../**/*.{ts,tsx}', '!../**/*.test.{ts,tsx}', '!../test/**'], {
  query: '?raw', import: 'default', eager: true,
}) as Record<string, string>

test('el código de la app no usa lookbehind en expresiones regulares', () => {
  expect(Object.keys(sources).length).toBeGreaterThan(50)
  expect(Object.keys(sources).filter((path) => /\(\?<[=!]/.test(sources[path]))).toEqual([])
})
