# Cartel para actualizar la app: diseño y plan

Fecha: 28/12/2026. Pedido: FUN-8. Dibujos aprobados: opción A (cartel abajo, sobre el menú, en las tres secciones).

## Qué se busca

Hoy, cuando hay una versión nueva, la app se recarga sola al abrir Hoy, o pide "Cerrala y volvé a abrirla". Además solo
busca versiones al cargar la página: si la app quedó abierta de fondo en el teléfono, puede pasar días sin enterarse.

Objetivos:

1. Con una versión nueva lista, aparece "Hay una versión nueva" con el botón "Actualizar" en Hoy, Rutina y Mis rutinas.
2. Al tocarlo, la app se recarga ya actualizada, con la cuenta abierta y sin perder datos.
3. Con un entrenamiento abierto el cartel no aparece; aparece cuando termina.
4. La app busca versiones nuevas también al volver a ella.
5. Con cuenta, la app nunca se recarga por su cuenta: solo cuando se toca el botón (o en otra ventana, ver Límites).

Fuera de alcance: mostrar qué cambió, avisos del teléfono, forzar la actualización, cambiar cuándo el servidor contesta
`update_required`.

## Cómo es hoy

- `vite-plugin-pwa` 0.20.5 con `registerType: 'prompt'`: el service worker nuevo se descarga entero y queda en espera.
- `main.tsx` llama a `registerSW({ onNeedRefresh })`, que anota `pendingUpdate` en la tabla `meta` de la base del
  dispositivo (`src/lib/pwa.ts`). `usePendingUpdate` lee la marca y aplica la versión: en Hoy, una vez por montaje y sin
  sesión abierta; en Entrar (`repeat`), cuando no hay nada escrito ni en curso.
- `NEW_VERSION_TEXT` se muestra en Mis rutinas, Cuenta y el panel de respaldo cuando la sincronización da `update_required`.

## Enfoque elegido

Tres formas de saber si hay una versión en espera:

| Opción | A favor | En contra |
|---|---|---|
| Seguir con la marca en `meta` | Ya existe | Queda vieja: si la app se cierra del todo, la versión en espera se activa sola y la marca sigue. El cartel aparecería sin nada que actualizar. |
| El evento `onNeedRefresh` en memoria | Poco código | workbox deja de escuchar después de la primera versión que encuentra pasado el primer minuto; si esa descarga falla, no se entera de la siguiente. |
| **Mirar el registro del navegador (`registration.waiting`)** | Es el dato real; no puede quedar viejo | Hay que escribir una pieza chica |

Va la tercera. `registerSW` se sigue usando para registrar; su `onRegisteredSW` entrega el registro.

## Diseño

### 1. Saber si hay versión nueva (`src/lib/pwa.ts`)

Guarda en memoria el registro y un estado: `none` | `waiting` | `applying` | `failed`.

- **Mirar** (`watchUpdates(registration)`): hay versión nueva cuando el registro tiene `waiting` **y** `active` (en la
  primera instalación no hay `active`, y eso no es una actualización). Se mira al recibir el registro, en cada
  `updatefound`, y en los cambios de estado del worker que se esté instalando, incluido el que ya se estaba instalando
  cuando llegó el registro.
- **Buscar** (`checkForUpdate()`): `registration.update()`. Sin señal falla en silencio. Sin registro no hace nada.
- **Aplicar** (`applyUpdate()`): le manda `{ type: 'SKIP_WAITING' }` a `registration.waiting` y recarga la página cuando ese
  worker queda `activated`. En la práctica la recarga llega antes, por `controllerchange` (la regla que sigue);
  `activated` cubre las páginas que no tenían service worker.
- **Página sin service worker** (la de la primera instalación, hasta que se recarga): si nadie más usa la app, el
  navegador activa la versión nueva sin esperar. Si se activa un worker distinto del que estaba activo al recibir el
  registro, el estado también es `waiting`, y Aplicar sin nada en espera recarga directo.
- **Recargar cuando otra ventana actualiza**: si la página ya tenía un service worker y cambia (`controllerchange`),
  recarga: los archivos de la versión vieja ya no están guardados. `vite-plugin-pwa` ya lo hace por dentro, pero solo si
  workbox vio la versión en espera; acá vale siempre. Todos los caminos nuestros comparten una guarda, para recargar una
  sola vez.

| Estado | Qué pasa | Pasa a |
|---|---|---|
| `none` | Al mirar hay una versión en espera | `waiting` |
| `waiting` | Se toca Actualizar | `applying` |
| `waiting` | Al mirar ya no hay ninguna en espera | `none` |
| `applying` | Se activa | Recarga |
| `applying` | Al mirar, haya o no una en espera; otro toque | Sigue igual |
| `applying` | Pasan 15 segundos sin activarse | `failed` |
| `failed` | Probar de nuevo, con una en espera | `applying` |
| `failed` | Probar de nuevo, sin ninguna en espera | `none`, y busca |
| `failed` | Al mirar sigue la misma en espera | Sigue igual |
| `failed` | Al mirar no hay ninguna en espera | `none` |
| `failed` | Aparece otra versión en espera | `waiting` |
| `failed` | Se activa tarde | Recarga |

- Se lee con `useSyncExternalStore` (`useUpdateState()`).

Desaparecen `PENDING_UPDATE_KEY`, `markUpdatePending`, `applyPendingUpdate` y `setUpdateApplier`. La marca que haya quedado
en `meta` no se lee más; no hace falta borrarla.

### 2. Cuándo se busca

- Al cargar (ya lo hace el navegador).
- Al volver a verse la app (`visibilitychange` a visible) y al recuperar la señal (`online`).
- Cuando cualquier sincronización da `update_required`: la automática, "Sincronizar ahora" y la de restaurar un respaldo.
  Se engancha en un punto común a las tres, no solo en el programador de `main.tsx`.

Hay un tope de una búsqueda por minuto. Cuenta solo las que terminaron bien: ni la carga ni una fallida lo gastan. Al
volver siempre se **mira** si hay una en espera, aunque el tope no deje buscar.

Se busca también con un entrenamiento abierto: es un pedido chico y no interrumpe; lo que espera es el cartel.

### 3. El cartel (`src/components/UpdateBanner.tsx`)

Se muestra si se cumple todo: hay cuenta; la ruta es `/`, `/rutina` o `/rutinas`; se sabe que no hay sesión abierta
(`useOpenSession() === null`); y el estado no es `none`. Mientras no se sabe si hay sesión, no se muestra.

| Estado | Texto | Botón |
|---|---|---|
| `waiting` | Hay una versión nueva | Actualizar |
| `applying` | Actualizando… | no hay |
| `failed` | No se pudo. Cerrá la app y volvé a abrirla. | Probar de nuevo |

- Flota sobre el menú, con 12 px de aire a los costados y arriba del menú, respetando la zona segura del iPhone. Fondo
  `surface2` con borde `line2`, esquinas de 16 px, ícono de recarga en `accent`, botón de 44 px.
- Suma espacio al final de la página para que la última fila se pueda leer y tocar.
- El texto va en un `role="status"` que existe desde antes de que aparezca el cartel, para que el lector de pantalla lo
  anuncie. No roba el foco.
- No se puede descartar: ocupa poco y desaparece al actualizar.
- Si no se puede leer la sesión abierta, no se muestra. Va en su propio límite de error, que no dibuja nada: una falla de
  la base en el cartel no puede tirar abajo la app (hoy lo que está al lado de las rutas no tiene límite). El límite se
  reinicia al cambiar de ruta, como `RouteErrorBoundary`.

### 4. Lo que cambia fuera del cartel

- **Hoy**: deja de aplicar la versión sola.
- **Entrar**: sigue aplicándola sola cuando no hay nada escrito, ni entrenamiento, ni pregunta, y la página está a la
  vista. Ahí no hay nada que perder ni menú donde poner el cartel. Usa el estado nuevo. Si falla no insiste: vuelve a
  probar la próxima vez que se abra.
- **Cuenta**: suma al final la línea "Versión del 28 dic, 21:40", en hora local. Sirve para saber qué versión tiene el
  teléfono.
- **`NEW_VERSION_TEXT`**: "Hay una versión nueva de la app y hace falta para sincronizar. Tocá Actualizar en Hoy o en
  Mis rutinas. Si no aparece, cerrá la app y volvé a abrirla." Vale en los tres lugares donde está. El del servidor (`server/app.py`) no se
  muestra y no se toca.

- **`vercel.json`**: hoy un archivo de `/assets/` que no existe contesta `index.html` con 200. Si una descarga se cruza con
  otra publicación, el service worker guardaría esa página en lugar del archivo. Se saca `/assets/` de esa regla, así
  contesta 404, la descarga falla entera y se reintenta en la próxima búsqueda.

## Casos

| Caso | Qué pasa |
|---|---|
| Se publica mientras la app está abierta de fondo | Al volver busca, descarga y aparece el cartel |
| Se cierra la app del todo con una versión en espera | El navegador puede activarla solo al abrir; si lo hizo, no hay cartel |
| Se publica otra versión con el cartel a la vista | La nueva reemplaza a la que esperaba; el botón aplica la última |
| Sin señal | No se busca. Si la versión ya se había descargado, el botón anda igual |
| Cambios sin subir al tocar Actualizar | Quedan en el teléfono y se suben después de recargar |
| Entrenamiento abierto en otro dispositivo que se sincroniza | Cuenta como abierto: el cartel espera |
| Termina el entrenamiento y vuelve a Hoy | Aparece el cartel |

## Límites y decisiones

- **Otra ventana de la misma app** (computadora) también se recarga al actualizar: comparten el service worker. Ya pasaba.
  Las series anotadas están guardadas.
- **La versión con el cartel no se estrena con el cartel**: la primera vez la aplica la app vieja, a su manera (al abrirla
  de nuevo o al volver a Hoy). El cartel se ve recién en la publicación siguiente.
- **Cada publicación muestra el cartel**, aunque solo haya cambiado el servidor: la fecha de armado va dentro de la app.
- **Recarga demorada**: después de tocar Actualizar suele tardar menos de un segundo, pero puede caer más tarde, incluso
  después de un `failed` o con un entrenamiento recién empezado. Es la excepción a los objetivos 3 y 5. Lo anotado está guardado; quedarse con la versión vieja sin sus
  archivos sería peor.
- **Volver a una versión anterior en Vercel** cuenta como versión nueva y también muestra el cartel.
- Se descarta esperar a que la sincronización termine antes de recargar: lo pendiente ya está en el teléfono.

## Plan

Rama `cartel-actualizar`. Prueba primero, después el código. Un commit por tarea.

**Tarea 1. `src/lib/pwa.ts` y sus pruebas.** `watchUpdates`, `checkForUpdate`, `applyUpdate`, `useUpdateState`, con un
registro falso en memoria. Pruebas: cada fila de la tabla de estados; ya había una en espera al registrar; ya se estaba
instalando al registrar; aparece después; primera instalación no cuenta; descarga fallida y después otra buena; el tope y
lo que no lo gasta; `update()` que falla; `controllerchange` recarga solo si la página ya tenía service worker; con los dos
avisos juntos recarga una vez; página sin service worker. Las funciones viejas se borran en la Tarea 2, para que cada
commit compile.

**Tarea 2. Conectar.** `main.tsx` (`onRegisteredSW`), buscar al volver, con señal y con `update_required` (en `syncNow`, por
donde pasan todas las sincronizaciones), Entrar con el estado nuevo, Hoy sin recarga automática, `vercel.json`. Borrar lo
viejo y adaptar `Home.test.tsx`, `SignIn.test.tsx`, `usePendingUpdate.test.tsx`,
`backupService.test.ts`. Pruebas: Hoy no recarga sola; Entrar sí, con las mismas condiciones de hoy.

**Tarea 3. Cartel y textos.** `UpdateBanner`, montado en `App.tsx`; `NEW_VERSION_TEXT`; la línea de versión en
`Account.tsx`, con su prueba. Pruebas del cartel: aparece en las tres
rutas y en ninguna otra; no con sesión abierta ni mientras no se sabe; aparece al terminarla; los tres estados; con la
base rota la pantalla sigue en pie. `Account.test.tsx` y `Routines.test.tsx` tienen el texto viejo escrito.

**Tarea 4. Recorrido en el navegador (`e2e/actualizar.spec.ts`).** Con una copia temporal de `dist` servida en su propio
puerto: entrar, cambiar un byte de `sw.js` en la copia, simular la vuelta a la app, ver el cartel, tocar y comprobar que la
página se recargó, el cartel se fue y la cuenta sigue abierta. Otro: con un entrenamiento abierto no aparece y al
terminarlo sí. Si el WebKit de Playwright no deja completar la actualización, este archivo solo corre en
Chromium: un proyecto más en `playwright.config.ts` y Chromium instalado en `.github/workflows/pruebas.yml`, sin cambiarle el
nombre al trabajo `Navegador` (es obligatorio para `main`).

**Tarea 5. Cierre.** Todas las pruebas, capturas a 390 px y 320 px en las tres secciones contra el dibujo, y una revisión
del cambio completo. PR. Pasar a `main` lo decide Fran. En la vista previa, un archivo inexistente de
`/assets/` contesta 404 y las rutas de la app siguen abriendo.

**Comprobar en el iPhone:**

1. Se publica esto. Se abre la app con señal, se espera medio minuto, se cierra del todo y se abre de nuevo.
2. Se confirma que ya es la versión nueva. Para eso, Cuenta muestra abajo de todo, en gris, "Versión del" con la fecha y
   hora de armado (`__APP_VERSION__`).
3. Se publica otra cosa (los dibujos nuevos) y se vuelve a la app sin cerrarla: aparece el cartel, se toca, y queda la
   versión nueva con la cuenta abierta.

## Revisión

Dos rondas con revisores independientes, 28/12/2026. Ronda 1: 0 graves, 2 altos, 6 medios, 3 bajos. Ronda 2: 0 graves,
0 altos, 3 medios, 6 bajos. Se aceptaron todos.
