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

// The new version is downloaded in the background and waits until "Actualizar" is tapped.
registerSW({ onRegisteredSW: (_url, registration) => registration && watchUpdates(registration) })
void requestPersistentStorage()
const { db, api, accounts, account, reload } = appCloud
if (account) {
  // In case the app was closed right while signing in.
  void finishPending(db, account).catch(() => undefined)
  // What the server had rejected is retried with each new version.
  void retryAfterUpdate(db, __APP_VERSION__).catch(() => undefined)
  const sync = async (): Promise<SyncOutcome> => {
    const outcome = await syncNow(db, api)
    // if the password was changed on another device, this phone no longer rings
    if (outcome === 'no_access') void appCloud.phone.accessDenied()
    return outcome
  }
  // The sync runs behind the scenes. First, the database has to be connected: it may have been deleted.
  void connectIfNeeded(db).catch(() => undefined).then(() => startScheduler(sync, db))
  // The reminders of this phone, if they are on.
  appCloud.phone.start()
} else {
  // A guest never syncs.
  void cleanGuest(db).catch(() => undefined)
}
watchAccount(account, reload)
keepRetryingLogout(accounts)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ReposProvider repos={repos}>
      {/* Without `startTransition`, which version 7 uses by default: each navigation is painted right away. */}
      <BrowserRouter useTransitions={false}>
        <App />
      </BrowserRouter>
    </ReposProvider>
  </StrictMode>,
)
