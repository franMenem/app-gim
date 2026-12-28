# Pantallas nuevas y usuario en toda la app — Plan de implementación

> Revisado en 2 rondas el 28/12/2026 (corte normal).

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Repartir Mis rutinas en cuatro pantallas y que sin cuenta en el dispositivo solo se vea Entrar.

**Architecture:** `App` decide con la cuenta que ya se leyó de `localStorage` al cargar (`useAccount().account`): sin ella dibuja `SignIn`; con ella, las rutas. Las piezas actuales de cuenta, importar y respaldo se conservan y se reparten en `/rutinas`, `/rutinas/agregar` y `/cuenta`. No cambian el servidor, las bases ni el protocolo.

**Tech Stack:** El actual, sin dependencias nuevas.

**Spec:** `docs/superpowers/specs/2026-12-28-pantallas-y-entrar-design.md`. Leerlo entero antes de cualquier tarea. Los dibujos (medidas, colores, textos) están fuera del repo; quien coordina pasa la ruta.

## Global Constraints

- Rama `claude/pantallas-y-entrar-61569b`. **Nada de push ni merge a `main`.** Quien ejecuta una tarea no commitea: deja los cambios y quien coordina revisa y commitea con rutas explícitas (`git add <ruta>`, nunca `-A`).
- El repo es público: nada de datos reales de Fran, mail, lesiones, rutas de su Mac ni claves.
- Puertos prohibidos: 5173, 4300, 8300. No tocar `.nube-local/` ni un Postgres ajeno. Navegador siempre headless. Frenar solo procesos propios.
- Las pantallas no llaman a `/api`, a Dexie ni a `localStorage` directo: usan `src/data`. (`InstallNotice` ya usa `localStorage`; queda.)
- Textos en rioplatense con voseo, copiados del spec. Comentarios en español, cortos, solo cuando explican un porqué.
- Colores de `tailwind.config.ts` (`line2` es `#3A4858`, `surface2` es `#1E2935`), fuentes de la app, controles de 44 px o más, campos de 16 px o más, ancho máximo 480 px.
- Los tests que ya existen no se borran: se adaptan y siguen comprobando lo mismo. Si uno deja de tener sentido por el spec (por ejemplo, restaurar sin cuenta), se dice cuál y por qué.
- Cada tarea termina con `npx tsc -b` limpio y sus tests en verde: `npx vitest run <archivos>`.

## Review Focus

1. **Alguien con `cuentaActiva` escrita por la versión anterior abre la app:** el primer dibujo ya es la app. → Tarea 2.
2. **Alguien suma sus datos y pierde la señal antes de sincronizar:** ve su rutina y puede entrenar, no la pantalla vacía. → Tareas 1, 3 y 5.
3. **Alguien con un entrenamiento sin cuenta de cuya rutina ya no queda nada:** igual lo puede terminar o descartar y entrar. → Tareas 1 y 2.
4. **Alguien aprieta Cancelar en "¿Son tuyas?" y entra enseguida con otra cuenta, con mala señal:** no se mezclan datos ni queda trabado. → Tarea 2.
5. **Nombres largos de rutina, de día y de usuario (30 caracteres) a 320 px:** nada se sale ni tapa botones. → Tareas 3, 4 y 6.

## Estructura de archivos

```
src/app/App.tsx                       la puerta: SignIn o las rutas (T2)
src/app/routes/SignIn.tsx             Entrar (T2, nuevo)
src/app/routes/Routines.tsx           Mis rutinas, ya sin importar, formato, cuenta ni respaldo (T3)
src/app/routes/AddRoutine.tsx         Agregar rutina (T3, nuevo)
src/app/routes/Account.tsx            Cuenta (T4, nuevo)
src/components/ListCard.tsx           tarjeta con filas que tocan o despliegan (T1, nuevo)
src/components/ScreenHeader.tsx       volver + título (T1, nuevo)
src/components/Avatar.tsx             círculo con la inicial (T1, nuevo)
src/components/AppIcon.tsx            el dibujo del ícono, sin fondo (T2, nuevo)
src/components/QuestionBox.tsx        la pregunta, sacada de AccountPanel (T1, nuevo)
src/components/GuestSession.tsx       terminar o descartar el entrenamiento sin cuenta (T2, nuevo)
src/components/RoutineCard.tsx        la rutina en uso (T3, nuevo)
src/components/AccountPanel.tsx       desaparece: se parte en SignIn y Account (T4)
src/data/hooks.ts                     useGuestSpace, useFirstSync, useDayCounts (T1)
src/data/usePendingUpdate.ts          aplicar la versión nueva, sacado de Home (T1, nuevo)
```

Las tareas 2, 3 y 4 se hacen a la par después de la 1, cada una solo en sus archivos. Mientras corren, un error de `tsc` en un archivo de otra tarea no cuenta. Ninguna borra `AccountPanel.tsx` ni `AccountPanel.test.tsx`: los leen como fuente, y quien coordina los borra al terminar las tres (tarea 4b).

**Quién se lleva cada prueba actual:**

| Hoy | Va a |
|---|---|
| `AccountPanel.test.tsx`: "sin cuenta" y "la pregunta" | T2, `SignIn.test.tsx`. De "con sesión abierta no deja entrar ni salir", T2 la mitad de entrar y T4 la de salir |
| `AccountPanel.test.tsx`: "adentro", "acceso vencido" y la copia | T4, `Account.test.tsx` |
| `Routines.test.tsx`: "importar una rutina", el ejemplo y el formato | T3, `AddRoutine.test.tsx` |
| `Routines.test.tsx`: "rutina activa y anteriores" | T3, se queda |
| `Routines.test.tsx`: "respaldo", "restaurar con una cuenta" | T4 las copia a `Account.test.tsx`; T3 las saca de `Routines.test.tsx` |
| `Routines.test.tsx`: "con una sesión abierta" | Importar y Activar, T3; Restaurar, T4 |
| `Routines.test.tsx`: "lo restaurado sin cuenta se puede sumar" | Se va: el spec lo reemplaza |

---

### Task 1: Lo que comparten las pantallas

**Files:**
- Create: `src/components/ListCard.tsx`, `ScreenHeader.tsx`, `Avatar.tsx`, `QuestionBox.tsx` y un test por lo que tenga lógica; `src/data/usePendingUpdate.ts`
- Modify: `src/data/repositories.ts`, `src/data/dexie/sessions.ts`, `src/data/dexie/routines.ts`, `src/data/hooks.ts`, `src/components/AccountPanel.tsx`, `src/components/useAccountActions.ts`, `src/components/NoRoutine.tsx`, `src/components/InstallNotice.tsx`, `src/components/cloudTexts.ts`, `src/components/BottomNav.tsx`, `src/app/App.tsx`, `src/app/routes/Home.tsx` y sus tests

**Interfaces (las usan las tareas 2, 3 y 4):**

```ts
// repositories.ts
SessionRepo.discard(sessionId: string, options?: { withSets?: boolean }): Promise<void>
RoutineRepo.countDays(): Promise<Record<string, number>> // días por rutina; la que no tiene ninguno no está

// hooks.ts
export type GuestSpace = { hasData: boolean; open?: { id: string; dayName?: string; sets: number } }
export function useGuestSpace(): GuestSpace | undefined        // undefined: leyendo, o no se pudo leer
export type FirstSync = 'waiting' | 'failed' | 'done'
export function useFirstSync(): FirstSync | undefined
export function useDayCounts(): Record<string, number> | undefined

// usePendingUpdate.ts
/** `ready`: se puede recargar ahora (`undefined`: todavía no se sabe). Sin `repeat`, se mira una sola vez por montaje. */
export function usePendingUpdate(ready: boolean | undefined, options?: { repeat?: boolean }): void

// cloudTexts.ts
export const NOT_FETCHED_TEXT = 'Todavía no pudimos traer los datos de tu cuenta.'
export const FETCHING_TEXT = 'Trayendo tus datos…'
export function rejectedText(count: number): string            // "1 cambio no se pudo subir. Hacé un respaldo y avisá."

// componentes
ScreenHeader({ title: string; back: string; backLabel: string })
Avatar({ username: string; size: 'small' | 'large' })          // 44 y 56 px, aria-hidden
ListCard({ children })                                          // <ul>
ListRow({ label: string; detail?: string; onClick(): void; disabled?: boolean; describedBy?: string
          expanded?: boolean; chevron?: boolean; danger?: boolean; children?: ReactNode })
QuestionBox({ question: Question; actions: Actions; onCancel?(): void })
InstallNotice({ children: ReactNode })                          // el texto lo pone cada pantalla
useAccountActions(): { …lo actual; cancel(): void }             // suelta la pregunta y vuelve al formulario
```

- [ ] **`discard` con series.** Con `withSets`, en la misma transacción borra las series de la sesión, las anota con `trackDelete(db, 'setLogs', …)` y después borra la sesión. Sin la opción sigue lanzando "La sesión tiene series". Tests: borra todo y anota los borrados; sin la opción no borra nada.
- [ ] **`countDays`.** Cuenta `routineDays` por `routineId`. Test con dos rutinas.
- [ ] **`useGuestSpace`.** Una `useLiveQuery` sobre `useCloudContext().db` con `try/catch` adentro que devuelve `undefined` si falla (el hook de Dexie relanza el error al dibujar y dejaría la pantalla sin formulario). `hasData`: hay rutinas, sesiones o series. `open`: la de `findOpenSession`, sus series contadas y el nombre del día si el día existe. Tests: vacío, con datos, abierta con y sin día, base que falla.
- [ ] **`useFirstSync`.** Sobre `useCloudStatus()`:

```ts
const GRACE_MS = 10_000 // desde que cargó la página: `performance.now()` cuenta desde ahí
if (!status) return undefined
if (!status.connected || status.lastSyncAt !== undefined) return 'done'
if (status.problem) return 'failed'                 // aunque se esté reintentando
return status.syncing || inGrace ? 'waiting' : 'failed'
```

  `inGrace` es un estado que arranca en `performance.now() < GRACE_MS` y pasa a falso con un `setTimeout` por lo que falte. Tests: los cuatro resultados y que un reintento después de un fallo no vuelve a `waiting`.
- [ ] **`usePendingUpdate`.** Mueve el efecto de `Home` (una sola comprobación por montaje, solo sin sesión abierta). Lee la marca con su propio `try/catch`: en Entrar la base puede fallar. `Home` lo usa y sus tests de versión pendiente siguen pasando. Con `repeat`, la aplica cada vez que la marca aparece con `ready` en verdadero, y **nunca** con `ready` en falso: Entrar se monta una sola vez por carga, y la primera marca se puede gastar antes de que el service worker esté registrado (`applyPendingUpdate` la borra primero). No hay bucle: la marca vuelve a escribirse solo si hay una versión esperando. Test: marca desde el inicio, aplicador que no hace nada, `markUpdatePending` otra vez → dos llamadas.
- [ ] **`ListRow`.** Botón de 56 px de alto mínimo, `label` en negrita y `detail` debajo. El nombre accesible es solo `label` (`aria-labelledby`) y `detail` va en `aria-describedby` junto con `describedBy`: así los tests siguen buscando `{ name: 'Hacer respaldo' }`. `chevron` dibuja la flecha; con `expanded` definido va `aria-expanded` y la flecha gira 90°. `children` se dibuja debajo del botón, dentro del mismo `<li>`, cuando hay.
- [ ] **`QuestionBox`** sale de `AccountPanel` sin cambiar textos. Con `onCancel` muestra un tercer botón, "Cancelar", bloqueado mientras se procesa una respuesta. `useAccountActions` suma `cancel()`: quita la pregunta y el error enseguida y llama a `cloud.cancelQuestion()` por detrás, sin lanzar. Si hay algo en curso no hace nada.
- [ ] **`NoRoutine`** usa `useFirstSync`: `undefined` o `waiting` → "Trayendo tus datos…" (`aria-busy`) debajo de `top`; `failed` → la pantalla de siempre más "Todavía no pudimos traer los datos de tu cuenta." con enlace "Ver Cuenta" a `/cuenta`. El botón pasa a "Agregar una rutina" y va a `/rutinas/agregar`.
- [ ] **`InstallNotice`** recibe el texto; conserva la marca, el cierre y `isSafariNotInstalled`. `Home` pasa el de "Hoy, ya adentro" del spec. El enlace "Ver Cuenta" del aviso de cambios viejos va a `/cuenta`.
- [ ] **`App` y `BottomNav`.** `App` suma las rutas `/rutinas/agregar` y `/cuenta` con componentes mínimos (`AddRoutine` y `Account`, solo el `ScreenHeader`) que completan las tareas 3 y 4. `BottomNav` se oculta además en `/rutinas/agregar` y en `/cuenta` con `matchPath` (exacto, acepta la barra final): en `/cuenta/link` se sigue viendo. Tests de las tres rutas.

### Task 2: Entrar y la puerta

**Files:**
- Create: `src/app/routes/SignIn.tsx`, `SignIn.test.tsx`, `src/components/AppIcon.tsx`, `src/components/GuestSession.tsx`
- Modify: `src/app/App.tsx`, `src/app/App.test.tsx`, `src/components/AccountForms.tsx` (solo `LoginForm`), `src/app/routes/AccountLink.tsx`, `AccountLink.test.tsx`

**Interfaces:** `GuestSession({ session: NonNullable<GuestSpace['open']>; id: string })`; `LoginForm` suma `large?: boolean` (campos y botón de 52 px del dibujo) y `onEdit?(): void` (se escribió algo; después de Cancelar el formulario vuelve vacío y el dato se reinicia).

- [ ] **La puerta.** Sin cuenta y fuera de `/cuenta/link` (`matchPath`, para aceptar la barra final) `App` dibuja solo `<RouteErrorBoundary><SignIn /></RouteErrorBoundary>`, sin rutas ni barra, y un efecto pasa la dirección a `/` con `replace`. En `/cuenta/link` sin cuenta, la ruta sin `BottomNav`.
- [ ] **`SignIn`.** Orden: ícono y título; `GuestSession` si hay `open`; la pregunta, o los avisos 2 y 3 y el formulario; error; "¿Olvidaste la contraseña?"; pie. El margen de arriba se achica en pantallas bajas o con avisos (`clamp`). `LoginForm` se bloquea **solo** si se sabe que hay un entrenamiento abierto, con `aria-describedby` a su aviso. Aviso de datos: con entrenamiento abierto no se ofrece el respaldo; en Safari sin instalar suma el texto de la sección 5, salvo con un entrenamiento abierto (pediría un respaldo que no se ofrece); el respaldo usa `useBackupFile` y `shareBackup`, con "Preparando…" y su error como en `BackupReminder`. `InstallNotice` solo cuando ya se leyó el espacio y no hay datos. Usa `usePendingUpdate` con `repeat` y `ready` solo si ya se leyó el espacio, no hay entrenamiento abierto, no se escribió nada, y no hay pregunta ni algo en curso. Con la base ilegible no se aplica desde acá: la activa el navegador al cerrar la app.
- [ ] **`GuestSession`.** "Quedó un entrenamiento sin terminar" + día y series. Sin series: "Descartarlo". Con series: "Terminarlo y guardarlo" (`sessions.finish(id, {})`) y "Descartarlo", que pide confirmación diciendo cuántas series se borran (`discard(id, { withSets: true })`). Las dos limpian `restEndAt` y `restFor`. Dos toques seguidos hacen una sola acción. Si falla, lo dice y deja reintentar.
- [ ] **`AccountLink`.** Sin cuenta, un enlace "Entrar" a `/` en todos los estados (en `done` es "Entrar acá"). Con la misma cuenta activa después de un `reset`, y con otra cuenta activa, los enlaces van a `/cuenta`. Los textos pierden "en Mis rutinas". En Safari sin instalar, sin cuenta activa y con datos sin cuenta, el texto "Entrá primero acá…"; `useGuestSpace` se llama desde `LinkPage`, para que `Done` ya lo sepa al dibujarse, y no se usa si hay una cuenta activa.
- [ ] **Tests de `SignIn`.** Los de "sin cuenta" y "la pregunta" de `AccountPanel.test.tsx` se mudan acá con lo que comprueban. Nuevos:
  - cada ruta (`/`, `/rutinas`, `/cuenta`, `/dia/x`, una que no existe) muestra Entrar, sin barra, y la dirección queda en `/`;
  - con `cuentaActiva` guardada en el formato actual, el primer dibujo es la app: se importa `App` con módulos nuevos (`vi.resetModules`) y se comprueba **sin esperar nada** que está la barra "Secciones" y no el campo Contraseña (`ReposProvider` y `CloudProvider` también se importan después de `resetModules`);
  - con `syncProblem` `no_access`, `offline` y `server_error` y una cuenta activa, Hoy muestra la rutina y deja empezar;
  - entrenamiento abierto sin series, con series, sin su día: terminar y descartar, y después Entrar se habilita;
  - base que no se puede leer: el formulario se usa y da el error;
  - Cancelar con `/api/logout` retenido: el formulario vuelve enseguida; un ingreso con otra cuenta espera su turno y, al soltar o fallar esa salida, termina sin llevarse datos. Esa espera (hasta 30 s con mala señal) es a propósito: una salida tardía podría borrar la cookie nueva;
  - avisos de instalar y de datos, en Safari con datos, sin datos y con un entrenamiento abierto, y fuera de Safari;
  - versión nueva pendiente: se aplica sin entrenamiento abierto y no con uno; también si la marca llega después del montaje, y no si ya se escribió algo, tampoco si se escribió antes de que terminara de leerse la base.
- [ ] **Tests de `AccountLink`** adaptados y nuevos para el enlace en cada estado y el texto con datos sin cuenta.

### Task 3: Mis rutinas y Agregar rutina

**Files:**
- Create: `src/components/RoutineCard.tsx`, `src/app/routes/AddRoutine.test.tsx`
- Modify: `src/app/routes/Routines.tsx`, `Routines.test.tsx`, `src/app/routes/AddRoutine.tsx`, `src/components/ImportPanel.tsx`, `src/lib/format.ts`, `format.test.ts`

**Interfaces:** `dayLabel(name: string): string` en `format.ts`: "Lunes" → "Lu", "miércoles" y "Miercoles" → "Mi"; cualquier otro nombre vuelve igual, sin espacios de más.

- [ ] **`Routines`.** Encabezado con `Avatar` dentro de un enlace a `/cuenta` llamado "Tu cuenta" (44 px). Aviso de cuenta: el problema (`NO_ACCESS_TEXT` o `NEW_VERSION_TEXT`) y los cambios rechazados (`rejectedText`), los dos si coinciden, en una sola caja con un enlace "Ver Cuenta". `RoutineCard`. "Guardadas" con día y uso, y botón "Usar" con `aria-label` "Usar {nombre}". "Agregar rutina" al pie, siempre. Sin rutinas, según `useFirstSync`: "Trayendo tus datos…", o "Todavía no tenés rutinas."; con `failed`, esta última más `NOT_FETCHED_TEXT`, con su enlace a Cuenta solo si no está ya la caja de aviso de arriba.
- [ ] **`RoutineCard`.** Con las piezas actuales (`DurationField`, exportar con el archivo armado antes del toque) mudadas tal cual. "Más opciones" (`aria-expanded`) abre duración, "Exportar CSV" e "Importada el …". Los días son una lista "Días": cada ficha muestra `dayLabel` con `aria-hidden` y el nombre entero para lector de pantalla. Las fichas crecen parejo, no bajan de su texto y pasan a otro renglón; un nombre más ancho que la tarjeta se corta con puntos.
- [ ] **`AddRoutine`.** `ScreenHeader` + `OpenSessionNote` si corresponde + `ImportPanel` con el aspecto y los textos del dibujo + "¿No tenés el archivo?" con dos `ListRow`: "Bajar un ejemplo" (el código actual) y "Cómo se arma el archivo", que despliega las columnas de `CSV_COLUMNS`. "Las 13 columnas" sale de `CSV_COLUMNS.length`. Al guardar: "Rutina guardada. Ya está en uso." + enlace "Ver mis rutinas".
- [ ] **Tests.** Los de importar y formato van a `AddRoutine.test.tsx`; los de activa y anteriores quedan. Nuevos: aviso de cuenta en cada caso y ninguno con `offline`; días de la semana y nombres libres; cantidad de días en guardadas; dos importaciones seguidas; `dayLabel`.

### Task 4: Cuenta

**Files:**
- Create: `src/app/routes/Account.test.tsx`
- Modify: `src/app/routes/Account.tsx`, `src/components/PeoplePanel.tsx`, `PeoplePanel.test.tsx`, `src/components/BackupPanel.tsx`

- [ ] **`Account`.** Encabezado, `Avatar` grande, usuario (hasta 30 caracteres, se parte si no entra) y chip "Guardado" o los estados actuales. Primera `ListCard`: "Sincronizar ahora" ("Sincronizando…" y bloqueada mientras corre), "Personas" (dueña; `detail` "Invitar y administrar cuentas") que despliega `PeopleList`, y "Cambiar contraseña" que despliega `PasswordForm`. Con el acceso vencido, en su lugar el aviso y `LoginForm`. Con la pregunta de cuenta recreada, `QuestionBox` (sin Cancelar) en lugar de esa tarjeta y de Salir. `BackupPanel`. La copia de antes de sumar los datos, si hay. Salir (`danger`) con su confirmación, que suma los dos textos nuevos del spec.
- [ ] **Un solo aviso con entrenamiento abierto:** "Terminá o descartá el entrenamiento para salir o restaurar un respaldo." con el enlace a la sesión; describe a Salir y a Restaurar.
- [ ] **`BackupPanel`.** Título "Respaldo" y dos `ListRow`: "Hacer respaldo" (`detail`: "Último: hoy", "Nunca hiciste uno" o "Preparando…") y "Restaurar respaldo" (`detail`: "Reemplaza todos tus datos"). Mensajes, errores y confirmación actuales debajo. Se va el texto de restaurar sin cuenta. Compartir sigue saliendo directo del toque.
- [ ] **`PeoplePanel`** exporta `PeopleList`; el botón que la abría lo reemplaza la fila. Al cerrar la fila se desmonta y el link secreto se va.
- [ ] **Tests.** Al mudarlos: "Preparando…" ya no es el nombre del botón sino su descripción, así que antes de tocar "Hacer respaldo" se espera `toBeEnabled()`. Los de "adentro", "acceso vencido", copia, respaldo y restaurar se mudan con lo que comprueban. Nuevos: el aviso único, los textos de salir, Personas no aparece sin ser dueña ni con el acceso vencido, respaldo a la vista con el acceso vencido.

### Task 4b: Juntar

- [ ] Quien coordina comprueba con la tabla de arriba que cada prueba actual tiene su lugar, borra `AccountPanel.tsx` y su test, y corre `npx tsc -b` y `npm test` completos.

### Task 5: Recorridos en el navegador

**Files:** Modify: `e2e/apoyo.ts`, `e2e/cuentas.spec.ts`, `e2e/nube.spec.ts`, `e2e/sesion.spec.ts`; Create: `e2e/entrar.spec.ts`

- [ ] **`apoyo.ts`.** `signIn` abre `/`; `entered` espera Hoy y después comprueba usuario y "Guardado" en `/cuenta`; `importRoutine` usa `/rutinas/agregar`. **Datos sin cuenta:** `seedGuest(page, steps)` escribe una `cuentaActiva` de mentira, corre los pasos por la interfaz (la app anda igual con el acceso vencido), suma las filas de las cinco tablas a `app-gimnasio`, que la app ya tiene que haber abierto, **sin vaciarla**, y borra la base de mentira y la marca. Empieza recargando, por si la prueba dejó `localStorage` pisado, y termina recargando en Entrar: lo escrito por fuera de Dexie no se ve hasta entonces. Así los datos son los que arma la app de verdad. `slowSync` pasa a `apoyo.ts`, con la opción de cortar `/api/sync`: `page.route` con un service worker activo puede no interceptar.
- [ ] **Las pruebas actuales** siguen comprobando lo mismo. Dos necesitan cuidado: "sin cuenta no se sincroniza" escucha los pedidos **después** de sembrar y dispara `online` y `visibilitychange` en Entrar; en "un traspaso cortado", antes de la segunda siembra se modifica a mano la rutina reservada (`isActive: false` y `updatedAt` más nuevo), que era lo que hacía importar otra. `sesion.spec.ts` entra con una cuenta y un servidor propio (puertos 4185 y 8792, `test.setTimeout(120_000)`) antes de cortar la señal, y cuenta las series en la base de la cuenta (`activeDb`).
- [ ] **`entrar.spec.ts`** (`mode: 'serial'`; puertos 4186, 4187 y 8793):
  - sin cuenta, varias rutas muestran Entrar; entrar lleva a Hoy; salir vuelve a Entrar;
  - ya adentro, sin señal y en una página nueva del mismo contexto (abrir en frío): la app, sin que el campo Contraseña haya existido en ningún momento (se mira con un `MutationObserver` puesto desde `addInitScript`), y se entrena;
  - entrenamiento sin cuenta abierto: terminarlo, entrar y sumarlo; otro caso, descartarlo;
  - sumar los datos con `/api/sync` cortado: Hoy muestra la rutina y deja empezar; al volver la señal sube todo;
  - Cancelar en la pregunta y entrar con otra cuenta contestando que no: los datos siguen en el espacio sin cuenta.

### Task 6: Mirar, README y cierre

- [ ] **Capturas** con WebKit headless (script fuera del repo, build de producción y API de prueba, puertos 4188 y 8794), de las cuatro pantallas y sus estados: a 390×844 contra los dibujos y a 320×568, con nombres de rutina, día y usuario largos. Se comprueba además con código que `scrollWidth` no pasa del ancho.
- [ ] **Actualización.** Script fuera del repo: build de `ef214e2` servido en un puerto, se entra con `ana`, se importa y se entrena una sesión; en el mismo contexto se cambia el build por el nuevo y se recarga hasta que entra la versión nueva. Tiene que correr el JS del build nuevo y seguir adentro, con las mismas filas, sin haber visto Contraseña. Segunda variante, con un entrenamiento abierto (Hoy no aplica la versión nueva a propósito): con señal, esperar a que el service worker nuevo quede en `waiting`; cortar la señal; cerrar todas las páginas del contexto y abrir una; comprobar lo mismo y que el entrenamiento sigue. Si el WebKit de Playwright no activa el nuevo al cerrar las páginas, se dice y queda para el iPhone. Tercera variante, sin cuenta y entre dos builds nuevos: parada en Entrar, termina corriendo el segundo.
- [ ] **README:** lo del punto 9 del spec. Además, "Correrla en local" explica que para pasar de Entrar hacen falta la API y una cuenta, y que lo más simple es `npm run probar-nube`; y la lista de recorridos que levantan el servidor suma `sesion.spec.ts` y `entrar.spec.ts`. Capturas nuevas en `docs/capturas/` (Entrar, Mis rutinas, Agregar rutina, Cuenta) con la rutina de demostración y un usuario inventado. Las otras se rehacen solo si cambiaron.
- [ ] **`2026-12-28-cuentas-design.md`:** una línea en Estado que diga qué reemplaza el diseño nuevo.
- [ ] **Todo junto:** `npx tsc -b`, `npm test`, `npm run build`, `npm run e2e`. El servidor no se toca: `npm run test:api` no hace falta.
- [ ] **Revisión del diff** (código, y aparte: claves, mail, rutas de la Mac, lesiones, rutina real), commits, `gh api user -q .login`, push de la rama y PR en español contra `main`, sin auto-merge.
