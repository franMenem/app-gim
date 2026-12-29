// Avisos: se suma al service worker generado (`importScripts` en vite.config.ts). Solo escucha `push` y
// `notificationclick`: nada de `install`, `activate` ni `message`, así el cartel de actualizar queda igual.
// Desde iOS 18.4 la notificación la muestra y la abre el sistema, sin pasar por acá.
;(() => {
  const home = () => `${self.location.origin}/avisos`

  /** Solo direcciones de la app. */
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
      // igual hay que mostrar algo: Safari da de baja al que recibe y no muestra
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
        // igual se le avisa
      }
      // la app navega sola, sin recargar
      open.postMessage({ type: 'AVISOS_NAVEGAR', url })
    })())
  })
})()
