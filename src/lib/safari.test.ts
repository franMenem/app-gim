import { expect, test } from 'vitest'

// Safari only understands lookbehind from 16.4 on: on an earlier iPhone the module does not load and the app does not
// open
const sources = import.meta.glob(['../**/*.{ts,tsx}', '!../**/*.test.{ts,tsx}', '!../test/**'], {
  query: '?raw', import: 'default', eager: true,
}) as Record<string, string>

test('el código de la app no usa lookbehind en expresiones regulares', () => {
  expect(Object.keys(sources).length).toBeGreaterThan(50)
  expect(Object.keys(sources).filter((path) => /\(\?<[=!]/.test(sources[path]))).toEqual([])
})
