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
import { cleanGuest, connectIfNeeded, finishPending, keepRetryingLogout, watchAccount } from '../data/accounts/boot'
import { appCloud } from '../data/cloudContext'
import { createRepos } from '../data/createRepos'
import { ReposProvider } from '../data/ReposProvider'
import { retryAfterUpdate } from '../data/sync/cloud'
import { syncNow } from '../data/sync/engine'
import type { SyncOutcome } from '../data/sync/protocol'
import { startScheduler } from '../data/sync/scheduler'
import { requestPersistentStorage, watchUpdates } from '../lib/pwa'
import { App } from './App'

const repos = createRepos()

// La versión nueva se descarga en segundo plano y queda esperando a que se toque Actualizar.
registerSW({ onRegisteredSW: (_url, registration) => registration && watchUpdates(registration) })
void requestPersistentStorage()
const { db, api, accounts, account, reload } = appCloud
if (account) {
  // Por si la app se cerró justo al entrar.
  void finishPending(db, account).catch(() => undefined)
  // Lo que el servidor había rechazado se vuelve a intentar con cada versión nueva.
  void retryAfterUpdate(db, __APP_VERSION__).catch(() => undefined)
  const sync = async (): Promise<SyncOutcome> => {
    const outcome = await syncNow(db, api)
    // si la contraseña se cambió en otro aparato, este teléfono ya no suena
    if (outcome === 'no_access') void appCloud.phone.accessDenied()
    return outcome
  }
  // La sincronización corre por detrás. Antes, la base tiene que estar conectada: puede haberse borrado.
  void connectIfNeeded(db).catch(() => undefined).then(() => startScheduler(sync, db))
  // Los avisos de este teléfono, si están prendidos.
  appCloud.phone.start()
} else {
  // Sin cuenta nunca se sincroniza.
  void cleanGuest(db).catch(() => undefined)
}
watchAccount(account, reload)
keepRetryingLogout(accounts)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ReposProvider repos={repos}>
      {/* Sin `startTransition`, que la versión 7 usa por defecto: cada navegación se pinta enseguida. */}
      <BrowserRouter useTransitions={false}>
        <App />
      </BrowserRouter>
    </ReposProvider>
  </StrictMode>,
)
