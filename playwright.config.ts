import { defineConfig, devices } from '@playwright/test'

// another copy of the repo may be running the e2e tests on the usual port
const PORT = Number(process.env.E2E_PORT) || 4173
const URL = `http://localhost:${PORT}`

export default defineConfig({
  testDir: 'e2e',
  // each file uses its own fixed ports: several files run at once, but the tests within one run one at a time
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
