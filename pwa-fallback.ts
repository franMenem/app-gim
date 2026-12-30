/**
 * Rutas que NO caen en `index.html` sin conexión: el servidor (`/api/`) y los archivos estáticos, por su extensión.
 * Las rutas de la app (por ejemplo `/historial/press%20inclinado%2030.5`, que lleva un punto) sí caen en `index.html`.
 */
export const NAVIGATE_FALLBACK_DENYLIST: RegExp[] = [/^\/api\//, /\.(csv|json|png|ico|svg|webmanifest|js|css|woff2?|txt|wasm)$/i]
