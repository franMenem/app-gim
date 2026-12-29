import { defineConfig, devices } from '@playwright/test'

// otra copia del repo puede estar corriendo los recorridos en el puerto de siempre
const PORT = Number(process.env.E2E_PORT) || 4173
const URL = `http://localhost:${PORT}`

export default defineConfig({
  testDir: 'e2e',
  // cada archivo usa puertos fijos propios: corren varios archivos a la vez, pero las pruebas de uno, de a una
  fullyParallel: false,
  reporter: 'list',
  use: {
    baseURL: URL,
    headless: true,
  },
  projects: [{ name: 'iPhone 13', use: { ...devices['iPhone 13'] } }],
  webServer: {
    command: `npm run preview -- --port ${PORT} --strictPort`,
    url: URL,
    reuseExistingServer: true,
  },
})
