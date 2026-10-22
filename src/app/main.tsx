import '@fontsource/barlow/400.css'
import '@fontsource/barlow/500.css'
import '@fontsource/barlow/600.css'
import '@fontsource/barlow/700.css'
import '@fontsource/barlow-condensed/600.css'
import '@fontsource/barlow-condensed/700.css'
import '../index.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { registerSW } from 'virtual:pwa-register'
import { createRepos } from '../data/createRepos'
import { ReposProvider } from '../data/ReposProvider'
import { markUpdatePending, requestPersistentStorage, setUpdateApplier } from '../lib/pwa'
import { App } from './App'

const repos = createRepos()

// La versión nueva se descarga en segundo plano y queda esperando; Inicio la aplica (ver `applyPendingUpdate`).
setUpdateApplier(registerSW({ onNeedRefresh: () => markUpdatePending(repos.meta) }))
void requestPersistentStorage()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ReposProvider repos={repos}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </ReposProvider>
  </StrictMode>,
)
