import { expect, test } from 'vitest'
import raw from '../../vercel.json?raw'

test('Vercel construye con Vite y manda /api a Python antes de caer en la app', () => {
  const config = JSON.parse(raw)
  // sin "framework", Vercel detecta FastAPI y le manda todos los pedidos a Python
  expect(config.framework).toBe('vite')
  expect(config.rewrites).toEqual([
    { source: '/api/(.*)', destination: '/api/index' },
    { source: '/(.*)', destination: '/index.html' },
  ])
})
