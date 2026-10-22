/**
 * Rutas que NO caen en `index.html` sin conexión: solo archivos estáticos, por su extensión.
 * Las rutas de la app (por ejemplo `/historial/press%20inclinado%2030.5`, que lleva un punto) sí caen en `index.html`.
 */
export const NAVIGATE_FALLBACK_DENYLIST: RegExp[] = [/\.(csv|json|png|ico|svg|webmanifest|js|css|woff2?|txt)$/i]
