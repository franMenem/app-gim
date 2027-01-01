/**
 * Routes that do NOT fall back to `index.html` offline: the server (`/api/`) and static files, by their extension.
 * App routes (for example `/historial/press%20inclinado%2030.5`, which has a dot) do fall back to `index.html`.
 */
export const NAVIGATE_FALLBACK_DENYLIST: RegExp[] = [/^\/api\//, /\.(csv|json|png|ico|svg|webmanifest|js|css|woff2?|txt|wasm)$/i]
