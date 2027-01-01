// Reminders: this is added to the generated service worker (`importScripts` in vite.config.ts). It only listens to
// `push` and `notificationclick`: no `install`, `activate` or `message`, so the update prompt stays the same.
// Since iOS 18.4 the system shows and opens the notification itself, without going through here.
;(() => {
  const home = () => `${self.location.origin}/avisos`

  /** Only the app's own addresses. */
  function ownUrl(value) {
    if (typeof value !== 'string') return home()
    try {
      const url = new URL(value, self.location.origin)
      return url.origin === self.location.origin ? url.href : home()
    } catch {
      return home()
    }
  }

  const text = (value, fallback) => (typeof value === 'string' && value ? value : fallback)

  self.addEventListener('push', (event) => {
    let notice
    try {
      notice = event.data.json().notification
    } catch {
      // something still has to be shown: Safari unsubscribes a client that receives a push and shows nothing
    }
    event.waitUntil(self.registration.showNotification(text(notice?.title, 'Gimnasio'), {
      body: text(notice?.body, 'Tenés un aviso.'),
      icon: '/pwa-192x192.png',
      data: { url: ownUrl(notice?.navigate) },
    }))
  })

  self.addEventListener('notificationclick', (event) => {
    event.notification.close()
    const url = ownUrl(event.notification.data?.url)
    event.waitUntil((async () => {
      const [open] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      if (!open) return self.clients.openWindow(url)
      try {
        await open.focus()
      } catch {
        // the app is told anyway
      }
      // the app navigates by itself, without reloading
      open.postMessage({ type: 'AVISOS_NAVEGAR', url })
    })())
  })
})()
