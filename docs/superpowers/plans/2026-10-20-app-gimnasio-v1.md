# App de gimnasio v1 — Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Una PWA instalable en el iPhone de Fran que importa su rutina desde CSV, guía cada sesión de gimnasio serie por serie y guarda todo en el teléfono, con respaldo completo.

**Architecture:** App 100 % cliente (Vite + React). Tres capas: `src/domain` (reglas puras, sin React ni Dexie), `src/data` (repositorios sobre IndexedDB con Dexie; única puerta a los datos) y pantallas en `src/app` + `src/components`. Un service worker deja la app usable sin conexión.

**Tech Stack:** Node 24 · npm · TypeScript 5.6 · Vite 5.4 · React 18.3 · React Router 6.26 · Tailwind 3.4 · Dexie 4.0 + dexie-react-hooks · Papa Parse 5.4 · vite-plugin-pwa 0.20 · @fontsource/barlow y @fontsource/barlow-condensed · Vitest 2.1 + @testing-library/react + fake-indexeddb · Playwright 1.48.

**Spec:** `docs/superpowers/specs/2026-10-15-app-gimnasio-design.md` (leerlo antes de empezar; las pantallas aprobadas están en maquetas privadas).

## Global Constraints

- Sin servidor, sin variables de entorno, sin llamadas de red en tiempo de ejecución. Las fuentes se empaquetan con @fontsource (no Google Fonts por CDN), para que funcionen sin conexión.
- `src/domain/**` no importa React, Dexie ni nada del navegador. Las pantallas no importan Dexie: usan `src/data`.
- Mobile first, diseñado para 390 px de ancho; todo control táctil mide al menos 44 × 44 px; nada provoca scroll horizontal.
- Un solo tema oscuro, con estos tokens de Tailwind tomados de las pantallas aprobadas: `ground #0E141A`, `surface #16202A`, `surface2 #1E2935`, `line #2A3746`, `fg #E9EEF3`, `muted #9AA8B6`, `accent #5B9BFF`, `onaccent #08111F`, `power #F2A93B`, `powerbg #2E2414`, `done #45C28A`, `donebg #13281F`, `warn #FFB4A8`, `warnbg #33191A`. Fuentes: `font-sans` Barlow (400–700), `font-display` Barlow Condensed (600, 700).
- Textos en español rioplatense, con voseo, como en las pantallas aprobadas.
- Identificadores con `crypto.randomUUID()`; fechas guardadas como ISO 8601 (`new Date().toISOString()`); todo registro lleva `createdAt` y `updatedAt`.
- Pesos en kg. Las entradas aceptan coma o punto decimal ("72,5" y "72.5"); se muestran con coma ("72,5 kg"). Fechas visibles en formato corto es-AR ("lun 6 oct").
- Las filas de los errores del CSV usan la numeración de una planilla: el encabezado es la fila 1 y el primer ejercicio la fila 2.
- Commits frecuentes, en español, con el prefijo `feat:`, `test:`, `chore:` o `fix:` y la línea `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` al final.

## Review Focus

1. **CSV guardado desde Excel o Google Sheets en español:** con BOM, finales de línea CRLF y `;` como separador. El usuario espera que se importe igual. → pruebas en la Tarea 3.
2. **Peso escrito con coma** ("72,5") en el teclado del iPhone: tiene que guardarse como 72,5 kg, no como 72 ni como error. → pruebas en las Tareas 2 y 12.
3. **App cerrada o recargada en medio de la sesión o del descanso:** al volver, la sesión sigue con sus series tildadas y el cronómetro muestra el tiempo que realmente queda. → pruebas en las Tareas 12 y 14.
4. **Archivo equivocado al importar un respaldo** (un CSV, un JSON de otra cosa, un respaldo de versión desconocida): mensaje claro y no se toca ningún dato. → pruebas en la Tarea 9.
5. **Editar, activar otra rutina o importar mientras hay una sesión abierta:** la sesión no puede quedar rota. Esas acciones se bloquean con el mensaje "Terminá la sesión abierta para hacer esto". → pruebas en las Tareas 10 y 19.

---

## Estructura de archivos

```
src/
  domain/
    types.ts            tipos compartidos
    text.ts             exerciseKey, parseReps, parseWeight, formatWeight
    csv/columns.ts      definición de columnas v1
    csv/parse.ts        parseRoutineCsv
    csv/export.ts       exportRoutineCsv
    plan.ts             unidades, orden de series, lo que sigue, descanso
    prefill.ts          precarga de peso y repeticiones
    overrides.ts        cambiar y juntar en la sesión
    schedule.ts         día sugerido, semana del plan, última vez por día
    timer.ts            cuentas del cronómetro
    history.ts          resumen del historial de un ejercicio
    backup.ts           formato y validación del respaldo
  data/
    db.ts               esquema Dexie
    repositories.ts     interfaces
    dexie/routines.ts   RoutineRepo
    dexie/sessions.ts   SessionRepo
    dexie/history.ts    HistoryRepo
    dexie/meta.ts       MetaRepo
    backupService.ts    exportar e importar respaldo, recordatorio
    ReposProvider.tsx   contexto useRepos()
    hooks.ts            hooks reactivos (useLiveQuery) para las pantallas
  lib/share.ts          compartir o descargar un archivo
  lib/wakeLock.ts       useWakeLock
  app/
    main.tsx, App.tsx   arranque y rutas
    routes/Home.tsx, Day.tsx, Rest.tsx, Close.tsx, History.tsx,
           Routine.tsx, Routines.tsx, EditItem.tsx
  components/
    BottomNav.tsx, SetCell.tsx, ExerciseCard.tsx, UnitCard.tsx,
    SwapSheet.tsx, JoinSheet.tsx, ImportPanel.tsx, BackupPanel.tsx,
    BackupReminder.tsx, Stepper.tsx, HistoryChart.tsx
public/ejemplo-rutina.csv
data/rutina-demo.csv
scripts/xlsx_a_csv.py
e2e/sesion.spec.ts
```

Las pruebas unitarias viven junto al archivo que prueban (`plan.ts` → `plan.test.ts`).

---

### Tarea 1: Proyecto base, estilos y navegación

**Files:**
- Create: `package.json`, `vite.config.ts`, `tsconfig.json`, `tailwind.config.ts`, `postcss.config.js`, `index.html`, `src/app/main.tsx`, `src/app/App.tsx`, `src/components/BottomNav.tsx`, `src/index.css`, `src/test/setup.ts`, `playwright.config.ts`, `vercel.json`, `.gitignore`
- Test: `src/app/App.test.tsx`

**Interfaces:**
- Produces: rutas `/` (Home), `/dia/:dayId`, `/descanso`, `/cierre`, `/historial/:exerciseKey`, `/rutina`, `/rutinas`, `/editar/:itemId` (componentes provisorios que muestran su título); `<BottomNav />` con "Hoy", "Rutina" y "Mis rutinas"; scripts `npm test`, `npm run build`, `npm run e2e`.

- [ ] **Step 1:** Crear el proyecto con `npm create vite@5 . -- --template react-ts` dentro de la carpeta del proyecto (el repositorio ya existe, con `docs/`). Instalar las dependencias del Tech Stack con versiones exactas.
- [ ] **Step 2:** Configurar Tailwind con los tokens y fuentes de Global Constraints; importar `@fontsource/barlow/{400,500,600,700}.css` y `@fontsource/barlow-condensed/{600,700}.css` en `main.tsx`; `body` con `bg-ground text-fg font-sans`, `color-scheme: dark`.
- [ ] **Step 3:** Configurar Vitest (`environment: 'jsdom'`, `setupFiles: ['src/test/setup.ts']`, que importa `fake-indexeddb/auto` y `@testing-library/jest-dom`) y Playwright (proyecto `iPhone 13`, `webServer` con `npm run preview`). `vercel.json`: `{"rewrites":[{"source":"/(.*)","destination":"/index.html"}]}`.
- [ ] **Step 4: Escribir la prueba que falla**

```tsx
test('la navegación inferior lleva a cada sección', async () => {
  render(<App />)  // con MemoryRouter en "/"
  await user.click(screen.getByRole('link', { name: 'Mis rutinas' }))
  expect(screen.getByRole('heading', { name: 'Mis rutinas' })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Mis rutinas' })).toHaveAttribute('aria-current', 'page')
})
```

- [ ] **Step 5:** `npm test -- App` → FAIL.
- [ ] **Step 6:** Implementar `App` con React Router y `BottomNav` (íconos SVG en línea, como en las pantallas; la pestaña activa en `text-accent` con `aria-current="page"`). La barra se oculta en `/dia/*`, `/descanso`, `/cierre` y `/editar/*`.
- [ ] **Step 7:** `npm test` y `npm run build` → PASS, sin errores de tipos.
- [ ] **Step 8:** Commit `chore: proyecto base con Vite, Tailwind y navegación`.

---

### Tarea 2: Tipos y utilidades de texto

**Files:**
- Create: `src/domain/types.ts`, `src/domain/text.ts`
- Test: `src/domain/text.test.ts`

**Interfaces:**
- Produces (`types.ts`):

```ts
export type Alternative = { name: string; note?: string }
type Stamped = { id: string; createdAt: string; updatedAt: string }
export type Routine = Stamped & { name: string; formatVersion: 1; durationWeeks?: number; isActive: boolean; activatedAt?: string }
export type RoutineDay = Stamped & { routineId: string; position: number; name: string; title?: string; notice?: string }
export type RoutineItem = Stamped & { dayId: string; position: number; block: string; name: string; sets: number; reps: string;
  tempo?: string; targetLoad?: string; restSeconds?: number; groupKey?: string; notes?: string; alternatives: Alternative[] }
export type RoutineTree = { routine: Routine; days: Array<RoutineDay & { items: RoutineItem[] }> }
export type ItemDraft = Omit<RoutineItem, keyof Stamped | 'dayId' | 'position'>
export type RoutineDraft = { days: Array<{ name: string; title?: string; notice?: string; items: ItemDraft[] }> }
export type SessionOverrides = { swaps: Record<string, string>; joins: string[][] }
export type Session = Stamped & { routineId: string; dayId: string; startedAt: string; finishedAt?: string;
  heelPain?: number; kneePain?: number; notes?: string; overrides: SessionOverrides }
export type SetLog = Stamped & { sessionId: string; itemId?: string; exerciseName: string; exerciseKey: string; setNumber: number;
  weightKg?: number; reps?: number; durationSeconds?: number; doneAt: string }
```

- Produces (`text.ts`): `exerciseKey(name: string): string`, `parseReps(reps: string): { kind: 'reps'; value: number } | { kind: 'time'; seconds: number } | { kind: 'none' }`, `parseWeight(input: string): number | undefined | 'invalid'`, `formatWeight(kg: number): string`.

- [ ] **Step 1: Escribir las pruebas que fallan**

```ts
test('exerciseKey normaliza mayúsculas, tildes y espacios', () => {
  expect(exerciseKey('  Press  Inclinado con Mancuernas ')).toBe('press inclinado con mancuernas')
  expect(exerciseKey('Extensión de Tríceps')).toBe(exerciseKey('extension de triceps'))
})
test.each([
  ['5', { kind: 'reps', value: 5 }], ['8-10', { kind: 'reps', value: 8 }], ['6 c/lado', { kind: 'reps', value: 6 }],
  ['10 × 5 seg', { kind: 'reps', value: 10 }], ['30 seg', { kind: 'time', seconds: 30 }],
  ['60 seg c/zona', { kind: 'time', seconds: 60 }], ['2 min', { kind: 'time', seconds: 120 }], ['AMRAP', { kind: 'none' }],
])('parseReps(%s)', (input, expected) => expect(parseReps(input)).toEqual(expected))
test('parseWeight acepta coma y punto', () => {
  expect(parseWeight('72,5')).toBe(72.5); expect(parseWeight('72.5')).toBe(72.5)
  expect(parseWeight(' 80 ')).toBe(80); expect(parseWeight('')).toBeUndefined(); expect(parseWeight('abc')).toBe('invalid')
  expect(parseWeight('-5')).toBe('invalid')
})
test('formatWeight usa coma y no muestra ,0', () => {
  expect(formatWeight(72.5)).toBe('72,5'); expect(formatWeight(80)).toBe('80')
})
```

- [ ] **Step 2:** `npm test -- text` → FAIL.
- [ ] **Step 3:** Implementar. Regla de `parseReps`: si el texto empieza con un número seguido (con espacios opcionales) de `seg`, `s` o `min`, es tiempo; si empieza con un número, son repeticiones; si no, `none`. `exerciseKey` usa `normalize('NFD')` y quita los diacríticos.
- [ ] **Step 4:** `npm test -- text` → PASS.
- [ ] **Step 5:** Commit `feat: tipos del dominio y utilidades de texto`.

---

### Tarea 3: Importar CSV

**Files:**
- Create: `src/domain/csv/columns.ts`, `src/domain/csv/parse.ts`
- Test: `src/domain/csv/parse.test.ts`

**Interfaces:**
- Consumes: tipos de la Tarea 2.
- Produces: `parseRoutineCsv(text: string): { ok: true; draft: RoutineDraft; warnings: string[] } | { ok: false; errors: CsvError[] }` con `type CsvError = { row?: number; column?: string; message: string }`; `CSV_COLUMNS` (las 13 columnas de la sección 5 del spec, en ese orden, con `required: boolean`).

- [ ] **Step 1: Escribir las pruebas que fallan** (archivos de prueba armados en cada test con un helper `csv(rows: string[][])`)

```ts
test('agrupa días y bloques por orden de aparición y toma título y aviso del primero no vacío')
  // dos días, el título del lunes en la segunda fila → draft.days[0].title === 'Gym A'
test('separa alternativas con | y su nota con ::', () => {
  // 'Sprint en bici 6 seg :: si preferís algo sin impacto | Kettlebell swing'
  expect(item.alternatives).toEqual([
    { name: 'Sprint en bici 6 seg', note: 'si preferís algo sin impacto' }, { name: 'Kettlebell swing' }])
})
test('acepta BOM, CRLF y ; como separador')              // mismo draft que la versión con comas
test('respeta comas dentro de comillas en notas')
test('falta una columna obligatoria en el encabezado', () => {
  expect(result).toEqual({ ok: false, errors: [{ message: 'Al archivo le falta la columna "series".' }] })
})
test('informa todos los errores por fila y no devuelve draft', () => {
  expect(result.errors).toContainEqual({ row: 14, column: 'series', message: 'Fila 14 · series tiene que ser un número entero mayor que 0 y dice "cuatro".' })
  expect(result.errors).toContainEqual({ row: 31, column: 'ejercicio', message: 'Fila 31 · falta ejercicio.' })
})
test('descanso_seg vacío queda sin cronómetro; negativo o no numérico es error')
test('un grupo repetido en filas no consecutivas del mismo día es error', () => {
  expect(result.errors).toContainEqual({ row: 6, column: 'grupo', message: 'Fila 6 · el grupo "A" tiene que ir en filas seguidas.' })
})
test('columnas desconocidas se ignoran con aviso', () => {
  expect(result.warnings).toEqual(['Se ignoró la columna "musculo".'])
})
test('archivo vacío o solo encabezado', () => {
  expect(result.errors).toEqual([{ message: 'El archivo no tiene ejercicios.' }])
})
```

- [ ] **Step 2:** `npm test -- parse` → FAIL.
- [ ] **Step 3:** Implementar con Papa Parse (`header: true`, `skipEmptyLines: 'greedy'`, `delimiter` autodetectado entre `,` y `;`, encabezados recortados y en minúsculas). Recortar espacios de todos los valores; vacío equivale a ausente.
- [ ] **Step 4:** `npm test -- parse` → PASS.
- [ ] **Step 5:** Commit `feat: importar rutinas desde CSV con validación por fila`.

---

### Tarea 4: Exportar CSV

**Files:**
- Create: `src/domain/csv/export.ts`, `public/ejemplo-rutina.csv`
- Test: `src/domain/csv/export.test.ts`

**Interfaces:**
- Consumes: `parseRoutineCsv`, `CSV_COLUMNS`, `RoutineTree`.
- Produces: `exportRoutineCsv(tree: RoutineTree): string` (separador `,`, CRLF, con BOM para que Excel respete las tildes, `titulo_dia` y `aviso_dia` solo en la primera fila de cada día).

- [ ] **Step 1: Escribir las pruebas que fallan**

```ts
test('exportar e importar devuelve la misma rutina', () => {
  const parsed = parseRoutineCsv(exportRoutineCsv(treeFromDraft(draft)))
  expect(parsed.ok && parsed.draft).toEqual(draft)   // draft con comillas, comas, alternativas con nota y grupos
})
test('el archivo de ejemplo es válido', () => {
  expect(parseRoutineCsv(readFileSync('public/ejemplo-rutina.csv', 'utf8')).ok).toBe(true)
})
```

- [ ] **Step 2:** `npm test -- export` → FAIL.
- [ ] **Step 3:** Implementar con `Papa.unparse` (`quotes` solo donde hace falta). Crear `public/ejemplo-rutina.csv` con un día de ejemplo: un par con grupo `A` (Back Squat + Box Jump al cajón, alternativas con nota), dos ejercicios sueltos y uno de tiempo ("30 seg").
- [ ] **Step 4:** `npm test -- export` → PASS.
- [ ] **Step 5:** Commit `feat: exportar rutina a CSV y archivo de ejemplo`.

---

### Tarea 5: Orden de la sesión, lo que sigue y descansos

**Files:**
- Create: `src/domain/plan.ts`
- Test: `src/domain/plan.test.ts`

**Interfaces:**
- Consumes: `RoutineItem`, `SessionOverrides`, `SetLog`.
- Produces:

```ts
export type Unit = { kind: 'single' | 'fileGroup' | 'sessionGroup'; block: string; itemIds: string[] }
export type PlannedSet = { itemId: string; setNumber: number }
export function buildUnits(items: RoutineItem[], overrides: SessionOverrides): Unit[]
export function unitSetOrder(unit: Unit, itemsById: Map<string, RoutineItem>): PlannedSet[]
export function nextSet(units: Unit[], itemsById: Map<string, RoutineItem>, logs: SetLog[]): PlannedSet | null
export function restAfter(done: PlannedSet, unit: Unit, itemsById: Map<string, RoutineItem>): number | undefined
```

- [ ] **Step 1: Escribir las pruebas que fallan**

```ts
test('filas consecutivas con el mismo groupKey forman un fileGroup; el resto son single, en orden')
test('un sessionGroup ocupa el lugar del primero de sus ejercicios y los saca de su posición original')
test('dentro de un grupo alterna serie a serie', () => {
  expect(unitSetOrder(parA, byId)).toEqual([{ itemId: 'a1', setNumber: 1 }, { itemId: 'a2', setNumber: 1 },
    { itemId: 'a1', setNumber: 2 }, { itemId: 'a2', setNumber: 2 } /* … */])
})
test('con distinta cantidad de series, cuando uno termina siguen las del otro')  // a1: 3 series, a2: 2
test('nextSet devuelve la primera pendiente aunque se hayan tildado series salteadas')
test('nextSet devuelve null cuando está todo hecho')
test('restAfter en single y fileGroup usa restSeconds del ejercicio hecho', () => {
  expect(restAfter({ itemId: 'a1', setNumber: 1 }, parA, byId)).toBe(20)
  expect(restAfter({ itemId: 'a2', setNumber: 1 }, parA, byId)).toBe(180)
})
test('restAfter en sessionGroup: sin descanso entre ejercicios y el mayor descanso al cerrar la vuelta', () => {
  expect(restAfter({ itemId: 'x', setNumber: 1 }, juntados, byId)).toBeUndefined()   // x: 90 s, y: 60 s
  expect(restAfter({ itemId: 'y', setNumber: 1 }, juntados, byId)).toBe(90)
})
```

- [ ] **Step 2:** `npm test -- plan` → FAIL.
- [ ] **Step 3:** Implementar. Una serie está hecha si existe un `SetLog` con su `itemId` y `setNumber`. El último ejercicio de una vuelta *n* es el último del grupo con `sets ≥ n`.
- [ ] **Step 4:** `npm test -- plan` → PASS.
- [ ] **Step 5:** Commit `feat: orden de la sesión, lo que sigue y descansos`.

---

### Tarea 6: Precarga, cambiar y juntar

**Files:**
- Create: `src/domain/prefill.ts`, `src/domain/overrides.ts`
- Test: `src/domain/prefill.test.ts`, `src/domain/overrides.test.ts`

**Interfaces:**
- Consumes: `parseReps`, `exerciseKey`, `SetLog`, `RoutineItem`, `SessionOverrides`.
- Produces:

```ts
export type Prefill = { weightKg?: number; reps?: number; durationSeconds?: number }
export function prefillFor(reps: string, setNumber: number, lastSessionLogs: SetLog[]): Prefill
export const emptyOverrides: SessionOverrides            // { swaps: {}, joins: [] }
export function effectiveName(item: RoutineItem, o: SessionOverrides): string
export function swap(o: SessionOverrides, itemId: string, alternativeName: string): SessionOverrides
export function unswap(o: SessionOverrides, itemId: string): SessionOverrides
export function joinCandidates(base: RoutineItem, dayItems: RoutineItem[], o: SessionOverrides, logs: SetLog[]):
  Array<{ item: RoutineItem; blockedReason?: string }>   // todos los del día menos el propio; los que no se pueden juntar traen el motivo
export function join(o: SessionOverrides, itemIds: string[]): SessionOverrides
export function separate(o: SessionOverrides, itemId: string): SessionOverrides
```

- [ ] **Step 1: Escribir las pruebas que fallan**

```ts
test('precarga la serie n de la última sesión', () => {
  expect(prefillFor('5', 2, logs /* s1 75×5, s2 77,5×5 */)).toEqual({ weightKg: 77.5, reps: 5 })
})
test('si la última sesión tuvo menos series, usa su última serie')
test('sin historial: repeticiones desde reps y peso vacío', () => {
  expect(prefillFor('6 c/lado', 1, [])).toEqual({ reps: 6 })
  expect(prefillFor('30 seg', 1, [])).toEqual({ durationSeconds: 30 })
  expect(prefillFor('AMRAP', 1, [])).toEqual({})
})
test('swap cambia el nombre efectivo y unswap lo restaura')
test('joinCandidates excluye el propio y da el motivo de los que no se pueden juntar', () => {
  expect(reasons).toEqual({ b1: 'Ya está en el par B', x: 'Ya está en una superserie de hoy', y: 'Ya empezaste este ejercicio', z: undefined })
})
test('join exige al menos 2 ejercicios y separate disuelve el grupo entero si queda uno solo')
```

- [ ] **Step 2:** `npm test -- prefill overrides` → FAIL.
- [ ] **Step 3:** Implementar como funciones puras que devuelven objetos nuevos.
- [ ] **Step 4:** `npm test -- prefill overrides` → PASS.
- [ ] **Step 5:** Commit `feat: precarga de series y cambios de la sesión`.

---

### Tarea 7: Agenda, cronómetro e historial (cálculos)

**Files:**
- Create: `src/domain/schedule.ts`, `src/domain/timer.ts`, `src/domain/history.ts`
- Test: `schedule.test.ts`, `timer.test.ts`, `history.test.ts` en `src/domain/`

**Interfaces:**
- Produces:

```ts
export function suggestedDayId(days: RoutineDay[], finished: Session[]): string | undefined
export function lastDoneByDay(finished: Session[]): Record<string, string>      // dayId → finishedAt
export function planWeek(r: Routine, today: Date): { week: number; of: number } | undefined
export function restEndAt(now: Date, seconds: number): string
export function remainingSeconds(endAt: string, now: Date): number              // redondeo hacia arriba, mínimo 0
export function shiftEnd(endAt: string, deltaSeconds: number, now: Date): string // nunca antes de now
export type SessionSummary = { sessionId: string; date: string; topWeightKg?: number; sets: SetLog[] }
export type HistorySummary = { last?: SessionSummary; monthAgo?: SessionSummary; sessions: SessionSummary[];
  points: Array<{ date: string; value: number; unit: 'kg' | 'reps' | 's' }> }
export function summarizeHistory(logs: SetLog[], now: Date): HistorySummary
```

- [ ] **Step 1: Escribir las pruebas que fallan**

```ts
test('día sugerido: el siguiente al último terminado, volviendo al primero; sin sesiones, el primero')
test('planWeek: activada hace 8 días → semana 2 de 6; con tope en la duración; sin duración → undefined')
test('remainingSeconds: faltan 1:47 aunque la app haya estado en segundo plano', () => {
  expect(remainingSeconds('2026-10-20T10:03:00.000Z', new Date('2026-10-20T10:01:13.200Z'))).toBe(107)
})
test('shiftEnd: −15 s nunca deja el fin antes de ahora')
test('historial: sesiones nuevas primero, peso más alto por sesión, últimas 12 en points en orden cronológico')
test('hace un mes: la sesión más cercana a 30 días atrás; ninguna si no hay sesiones con más de 15 días')
test('sin peso registrado, points usa repeticiones (o segundos)')
```

- [ ] **Step 2:** `npm test -- schedule timer history` → FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** `npm test -- schedule timer history` → PASS.
- [ ] **Step 5:** Commit `feat: día sugerido, semana del plan, cronómetro e historial`.

---

### Tarea 8: Base local y repositorios

**Files:**
- Create: `src/data/db.ts`, `src/data/repositories.ts`, `src/data/dexie/{routines,sessions,history,meta}.ts`, `src/data/ReposProvider.tsx`, `src/data/hooks.ts`
- Test: `src/data/dexie/routines.test.ts`, `src/data/dexie/sessions.test.ts`, `src/data/dexie/history.test.ts`

**Interfaces:**
- Consumes: tipos de la Tarea 2, `exerciseKey`.
- Produces (`repositories.ts`):

```ts
export interface RoutineRepo {
  importDraft(draft: RoutineDraft, name: string, durationWeeks?: number): Promise<Routine>   // queda activa
  list(): Promise<Routine[]>
  getActiveTree(): Promise<RoutineTree | undefined>
  getTree(routineId: string): Promise<RoutineTree | undefined>
  activate(routineId: string): Promise<void>
  setDuration(routineId: string, weeks?: number): Promise<void>
  remove(routineId: string): Promise<void>
  getItem(itemId: string): Promise<RoutineItem | undefined>
  updateItem(item: RoutineItem): Promise<void>
  addItem(dayId: string, draft: ItemDraft, position: number): Promise<RoutineItem>
  removeItem(itemId: string): Promise<void>
  moveItem(itemId: string, toPosition: number): Promise<void>
}
export interface SessionRepo {
  getOpen(): Promise<Session | undefined>
  start(routineId: string, dayId: string): Promise<Session>              // falla si ya hay una abierta
  setOverrides(sessionId: string, o: SessionOverrides): Promise<void>
  finish(sessionId: string, closing: { heelPain?: number; kneePain?: number; notes?: string }): Promise<void>
  listFinished(routineId?: string): Promise<Session[]>
  logSet(log: Omit<SetLog, 'id' | 'createdAt' | 'updatedAt' | 'exerciseKey'>): Promise<SetLog>
  updateSet(log: SetLog): Promise<void>
  removeSet(logId: string): Promise<void>
  logsForSession(sessionId: string): Promise<SetLog[]>
}
export interface HistoryRepo {
  logsForExercise(exerciseKey: string): Promise<SetLog[]>
  lastSessionLogs(exerciseKey: string, excludeSessionId?: string): Promise<SetLog[]>
  doneInstead(itemName: string): Promise<Array<{ name: string; count: number }>>   // alternativas hechas en su lugar
}
export interface MetaRepo { get(key: string): Promise<string | undefined>; set(key: string, value: string | undefined): Promise<void> }
export type Repos = { routines: RoutineRepo; sessions: SessionRepo; history: HistoryRepo; meta: MetaRepo }
```

- `db.ts`: Dexie `'app-gimnasio'`, versión 1, tablas e índices exactamente como la tabla de la sección 7 del spec (`setLogs` con `[exerciseKey+doneAt]`).
- `ReposProvider.tsx`: `<ReposProvider repos?>` y `useRepos(): Repos`. `hooks.ts`: `useActiveTree()`, `useOpenSession()`, `useSessionLogs(sessionId)`, `useFinishedSessions()`, `useRoutines()` con `useLiveQuery`.
- Claves de `meta` usadas en el resto del plan: `lastBackupAt`, `restEndAt`, `restFor` (JSON `{ itemId, setNumber }`), `pendingUpdate`.

- [ ] **Step 1: Escribir las pruebas que fallan** (cada test con una base nueva: `await db.delete(); await db.open()`)

```ts
test('importDraft guarda días e ítems en orden, con ids y fechas, y deja una sola rutina activa')
test('activate desactiva la anterior')
test('remove borra días e ítems y conserva sesiones y series')
test('moveItem reordena posiciones del día sin huecos ni repetidos')
test('start falla si ya hay una sesión abierta', async () => {
  await sessions.start(r, d); await expect(sessions.start(r, d)).rejects.toThrow('Ya hay una sesión abierta')
})
test('logSet calcula exerciseKey desde exerciseName')
test('lastSessionLogs devuelve las series de la sesión más reciente de ese ejercicio, excluyendo la actual')
test('doneInstead cuenta las alternativas usadas en lugar de un ejercicio con ese nombre')
```

- [ ] **Step 2:** `npm test -- src/data` → FAIL.
- [ ] **Step 3:** Implementar. Las operaciones de varias tablas van en `db.transaction('rw', …)`.
- [ ] **Step 4:** `npm test -- src/data` → PASS.
- [ ] **Step 5:** Commit `feat: base local con Dexie y repositorios`.

---

### Tarea 9: Respaldo completo

**Files:**
- Create: `src/domain/backup.ts`, `src/data/backupService.ts`, `src/lib/share.ts`
- Test: `src/domain/backup.test.ts`, `src/data/backupService.test.ts`

**Interfaces:**
- Consumes: `db`, `MetaRepo`, tipos.
- Produces:

```ts
export type BackupV1 = { app: 'app-gimnasio'; version: 1; exportedAt: string; routines: Routine[]; routineDays: RoutineDay[];
  routineItems: RoutineItem[]; sessions: Session[]; setLogs: SetLog[] }
export function validateBackup(json: unknown): { ok: true; backup: BackupV1; counts: { routines: number; sessions: number; sets: number } }
  | { ok: false; message: string }
export function exportBackup(): Promise<BackupV1>
export function importBackup(b: BackupV1): Promise<void>          // reemplaza todo en una transacción
export function markBackupDone(now: Date): Promise<void>
export function backupReminderDue(now: Date): Promise<boolean>     // 7 días desde lastBackupAt y hubo sesiones terminadas después
export function shareOrDownload(file: File): Promise<'shared' | 'downloaded' | 'cancelled'>
```

Nombre del archivo: `respaldo-gimnasio-AAAA-MM-DD.json`.

- [ ] **Step 1: Escribir las pruebas que fallan**

```ts
test('exportar e importar devuelve exactamente los mismos datos')
test('importar reemplaza: lo que había y no está en el respaldo desaparece')
test.each([
  ['texto que no es JSON', 'Este archivo no es un respaldo de la app.'],
  ['{"app":"otra"}', 'Este archivo no es un respaldo de la app.'],
  ['{"app":"app-gimnasio","version":2}', 'Este respaldo es de una versión más nueva de la app. Actualizala e intentá de nuevo.'],
  ['respaldo con una sesión sin id', 'El respaldo está incompleto o dañado. No se cambió nada.'],
])('validateBackup rechaza %s', (input, message) => expect(validateBackup(parse(input))).toEqual({ ok: false, message }))
test('un respaldo inválido no toca los datos actuales')
test('recordatorio: nunca hecho y con sesiones → true; hecho hace 3 días → false; hace 8 días sin sesiones nuevas → false')
```

- [ ] **Step 2:** `npm test -- backup` → FAIL.
- [ ] **Step 3:** Implementar. `shareOrDownload`: si `navigator.canShare?.({ files: [file] })`, usar `navigator.share`; si el usuario cancela (`AbortError`) devolver `'cancelled'`; si no hay soporte, descargar con un `<a download>` y `URL.createObjectURL`.
- [ ] **Step 4:** `npm test -- backup` → PASS.
- [ ] **Step 5:** Commit `feat: respaldo completo con recordatorio`.

---

### Tarea 10: Pantalla Mis rutinas (importar, activar, respaldo)

**Files:**
- Create: `src/app/routes/Routines.tsx`, `src/components/ImportPanel.tsx`, `src/components/BackupPanel.tsx`
- Test: `src/app/routes/Routines.test.tsx`

**Interfaces:**
- Consumes: `parseRoutineCsv`, `CSV_COLUMNS`, `useRepos`, `useRoutines`, `useOpenSession`, `validateBackup`, `exportBackup`, `importBackup`, `markBackupDone`, `shareOrDownload`, `exportRoutineCsv`.

Comportamiento (pantalla "Mis rutinas" aprobada): tarjeta de la activa con "Editar" (lleva a `/rutina`), "Exportar CSV" (comparte `<nombre-de-la-rutina>.csv` con `exportRoutineCsv` y `shareOrDownload`) y "Duración: N semanas" editable (o "Sin duración"), que usa `setDuration`; lista de anteriores con "Activar"; importar con `<input type="file" accept=".csv,text/csv">` → errores (todos, con el texto exacto del parser, y "Corregí el archivo y volvé a elegirlo. No se guardó nada.") o vista previa ("5 días · 23 bloques · 102 ejercicios", nombre editable que por defecto es el nombre del archivo sin extensión, duración en semanas opcional) y "Guardar rutina"; sección "Formato del archivo" con las columnas de `CSV_COLUMNS` y enlace a `/ejemplo-rutina.csv`; sección "Respaldo" con "Hacer respaldo", "Restaurar respaldo" (muestra los conteos y pide confirmar con "Reemplazar todos mis datos") y "Último respaldo: hace N días" o "Nunca hiciste un respaldo".

- [ ] **Step 1: Escribir las pruebas que fallan**

```tsx
test('importar un CSV válido muestra la vista previa y al guardar queda como rutina activa')
test('Exportar CSV comparte un archivo que vuelve a importarse igual')
test('importar un CSV con errores los lista por fila y no guarda nada')
test('con una sesión abierta, Importar, Activar y Restaurar están deshabilitados con "Terminá la sesión abierta para hacer esto"')
test('restaurar un archivo que no es respaldo muestra el mensaje y no cambia la lista de rutinas')
```

- [ ] **Step 2:** `npm test -- Routines` → FAIL.
- [ ] **Step 3:** Implementar siguiendo la pantalla aprobada (clases de Tailwind con los tokens).
- [ ] **Step 4:** `npm test -- Routines` → PASS.
- [ ] **Step 5:** Commit `feat: pantalla Mis rutinas con importación y respaldo`.

---

### Tarea 11: Pantalla Inicio

**Files:**
- Create: `src/app/routes/Home.tsx`, `src/components/BackupReminder.tsx`
- Test: `src/app/routes/Home.test.tsx`

**Interfaces:**
- Consumes: `useActiveTree`, `useOpenSession`, `useFinishedSessions`, `suggestedDayId`, `lastDoneByDay`, `planWeek`, `backupReminderDue`, `SessionRepo.start`.

Comportamiento (pantalla "Inicio" aprobada): encabezado "Rutina activa · Semana N de M" (sin la semana si no hay duración) y nombre; tarjeta "Te toca" con el día sugerido, título, cantidad de ejercicios y "el último fue el <día>"; botón "Empezar <día>" que crea la sesión y navega a `/dia/:dayId`; lista "O elegí otro día" con la fecha de la última vez de cada día (o "Sugerido"). Con sesión abierta, la tarjeta dice "Sesión en curso" y el botón "Seguir <día>". Sin rutina activa: "Todavía no tenés una rutina" y botón "Importar una rutina" a `/rutinas`. Si `backupReminderDue`, aviso "Hace N días que no hacés un respaldo" con botón "Hacer respaldo".

- [ ] **Step 1: Escribir las pruebas que fallan**

```tsx
test('sugiere el día siguiente al último terminado y Empezar abre la sesión de ese día')
test('con sesión abierta muestra Seguir y no crea otra')
test('sin rutina activa invita a importar')
test('muestra la semana del plan solo si la rutina tiene duración')
```

- [ ] **Step 2:** `npm test -- Home` → FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** `npm test -- Home` → PASS.
- [ ] **Step 5:** Commit `feat: pantalla Inicio con día sugerido`.

---

### Tarea 12: Pantalla Día

**Files:**
- Create: `src/app/routes/Day.tsx`, `src/components/UnitCard.tsx`, `src/components/ExerciseCard.tsx`, `src/components/SetCell.tsx`
- Test: `src/app/routes/Day.test.tsx`

**Interfaces:**
- Consumes: `buildUnits`, `unitSetOrder`, `nextSet`, `restAfter`, `prefillFor`, `effectiveName`, `parseWeight`, `formatWeight`, `restEndAt`, repos y hooks.
- Produces: al tildar una serie con descanso, guarda `restEndAt` y `restFor` en `meta` y navega a `/descanso` (la Tarea 14 implementa esa pantalla; hasta entonces es la provisoria de la Tarea 1).

Comportamiento (pantalla "Día en curso" aprobada): encabezado con "<Día> · <título>", "N min · X de Y ejercicios" y barra de progreso; aviso del día; bloques con todas sus series hechas plegados con "X de X"; cada unidad como tarjeta (grupos con "PAR A · VUELTA n DE m", transferencias explosivas en `powerbg` cuando el ejercicio es el segundo de un fileGroup); la unidad que contiene `nextSet` resaltada con borde `accent` y su serie con "Serie n"; "La vez anterior (<fecha>): 75 kg × 5 · 5 · 5 · 5"; acciones Cambiar, Historial, Nota y Juntar con… (Cambiar y Juntar abren hojas que implementa la Tarea 15; acá solo el botón). Tocar una serie pendiente la tilda con los valores precargados; mantener presionada (500 ms) o tocar una serie hecha abre un editor de peso y repeticiones (teclado `inputmode="decimal"`), con "Destildar". Abajo, "Terminar sesión" lleva a `/cierre`.

- [ ] **Step 1: Escribir las pruebas que fallan**

```tsx
test('tocar la serie que sigue la registra con la precarga y resalta la siguiente del par (A2 serie 1)')
test('editar el peso a "72,5" guarda 72.5 y lo muestra como "72,5 kg"')
test('destildar borra la serie y vuelve a ser la que sigue')
test('recargar la pantalla con la sesión abierta conserva las series tildadas')
test('un bloque con todas sus series hechas se muestra plegado')
test('al tildar una serie con descanso guarda restEndAt y navega a /descanso; sin descanso se queda')
```

- [ ] **Step 2:** `npm test -- Day` → FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** `npm test -- Day` → PASS.
- [ ] **Step 5:** Commit `feat: pantalla del día con registro de series`.

---

### Tarea 13: Cierre de sesión

**Files:**
- Create: `src/app/routes/Close.tsx`, `src/components/Stepper.tsx`
- Test: `src/app/routes/Close.test.tsx`

**Interfaces:**
- Consumes: `SessionRepo.finish`, `useOpenSession`, `useSessionLogs`, `buildUnits`.

Comportamiento (pantalla "Cierre" aprobada): minutos desde `startedAt`, "X/Y ejercicios", cantidad de cambios, frase con los cambios y lo que quedó sin hacer; dolor de talón y de rodilla con `Stepper` (0 a 10, empieza vacío y muestra "—" hasta que se toca; etiquetas 0 "Nada", 1–2 "Casi nada", 3–4 "Molestia leve", 5–6 "Molestia moderada", 7–8 "Dolor fuerte", 9–10 "Dolor muy fuerte"); nota; "Guardar y terminar" y "Terminar sin responder" cierran la sesión y vuelven a `/`. Si se terminó con series pendientes, nada se pierde.

- [ ] **Step 1: Escribir las pruebas que fallan**

```tsx
test('guardar y terminar cierra la sesión con talón 3 y rodilla 1')
test('terminar sin responder cierra la sesión sin dolor ni nota')
test('el stepper no baja de 0 ni sube de 10')
```

- [ ] **Step 2:** `npm test -- Close` → FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** `npm test -- Close` → PASS.
- [ ] **Step 5:** Commit `feat: cierre de sesión con registro de dolor`.

**Hito 1 cumplido:** la app ya sirve en el gimnasio (sin cronómetro ni instalación).

---

### Tarea 14: Cronómetro de descanso y pantalla encendida

**Files:**
- Create: `src/app/routes/Rest.tsx`, `src/lib/wakeLock.ts`
- Modify: `src/app/routes/Day.tsx` (activar `useWakeLock(true)`)
- Test: `src/app/routes/Rest.test.tsx`, `src/lib/wakeLock.test.ts`

**Interfaces:**
- Consumes: `remainingSeconds`, `shiftEnd`, `nextSet`, `MetaRepo` (`restEndAt`, `restFor`).
- Produces: `useWakeLock(active: boolean): void`.

Comportamiento (pantalla "Descanso" aprobada): anillo de progreso y cuenta regresiva m:ss desde `restEndAt`, "de m:ss", contexto ("Par A · vuelta 3 de 4 completa"), botones "−15 s", "+15 s" y "Saltar"; "Lo que sigue" con ejercicio, serie y precarga. Al llegar a 0: `navigator.vibrate?.([200, 100, 200])`, texto "¡A la serie!" y vuelta automática a `/dia/:dayId` a los 2 s. "Saltar" y el botón de cerrar borran `restEndAt`. Sin `restEndAt`, redirige al día. `useWakeLock` pide `navigator.wakeLock.request('screen')`, lo vuelve a pedir en `visibilitychange` cuando la página está visible, lo suelta al desmontar y nunca lanza error si no hay soporte.

- [ ] **Step 1: Escribir las pruebas que fallan** (con `vi.useFakeTimers()`)

```tsx
test('muestra 1:47 si faltan 107 s y llega a 0 sin desfasarse tras avanzar el reloj')
test('+15 s y −15 s mueven el fin; −15 s no baja de 0')
test('al volver a abrir la app con restEndAt guardado muestra el tiempo que queda')
test('al terminar vuelve al día')
test('useWakeLock no falla sin navigator.wakeLock y vuelve a pedirlo al volver a estar visible')
```

- [ ] **Step 2:** `npm test -- Rest wakeLock` → FAIL.
- [ ] **Step 3:** Implementar; refresco de pantalla cada 250 ms calculando desde `restEndAt`.
- [ ] **Step 4:** `npm test -- Rest wakeLock` → PASS.
- [ ] **Step 5:** Commit `feat: cronómetro de descanso y pantalla encendida`.

---

### Tarea 15: Cambiar ejercicio y juntar con…

**Files:**
- Create: `src/components/SwapSheet.tsx`, `src/components/JoinSheet.tsx`
- Modify: `src/app/routes/Day.tsx`
- Test: `src/components/SwapSheet.test.tsx`, `src/components/JoinSheet.test.tsx`

**Interfaces:**
- Consumes: `swap`, `unswap`, `joinCandidates`, `join`, `separate`, `SessionRepo.setOverrides`.

Comportamiento (pantallas "Cambiar ejercicio" y "Juntar con…" aprobadas): hojas inferiores con `role="dialog"`. Cambiar: título "Cambiar <nombre>", "Vale solo para hoy. Las series quedan guardadas en el historial del ejercicio que elijas.", alternativas con su nota, "Mantener <nombre original>", botón "Cambiar por <alternativa>"; si el ejercicio no tiene alternativas: "Este ejercicio no tiene alternativas. Podés agregarlas en el editor." Un ejercicio cambiado muestra "En lugar de <original>" y la opción de volver. Juntar: título "Juntar <nombre> con…", los candidatos de `joinCandidates` que se pueden juntar y debajo, deshabilitados, los que tienen `blockedReason` con ese motivo, botón "Juntar los N ejercicios". El grupo armado se ve con "Superserie de hoy · solo esta sesión" y "Separar".

- [ ] **Step 1: Escribir las pruebas que fallan**

```tsx
test('cambiar por una alternativa registra las series siguientes con el nombre de la alternativa')
test('un ejercicio con series hechas no se puede juntar y lo dice')
test('juntar dos ejercicios los alterna serie a serie y Separar los devuelve a su lugar')
```

- [ ] **Step 2:** `npm test -- SwapSheet JoinSheet` → FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** `npm test -- SwapSheet JoinSheet` → PASS.
- [ ] **Step 5:** Commit `feat: cambiar ejercicio y juntar en superserie durante la sesión`.

---

### Tarea 16: Historial de un ejercicio

**Files:**
- Create: `src/app/routes/History.tsx`, `src/components/HistoryChart.tsx`
- Test: `src/app/routes/History.test.tsx`

**Interfaces:**
- Consumes: `HistoryRepo.logsForExercise`, `HistoryRepo.doneInstead`, `summarizeHistory`, `formatWeight`.

Comportamiento (pantalla "Historial" aprobada): título con el nombre del ejercicio y "Historial · N sesiones"; tarjetas "Última vez · <fecha>" y "Hace un mes · <fecha>" (esta solo si existe); gráfico SVG de línea con `points` (eje Y con 4 marcas redondas que contienen todos los valores, línea de 2 px en `accent`, puntos de 10 px con borde del color de la tarjeta, solo el último punto etiquetado, `role="img"` con `aria-label` que lista fecha y valor de cada punto); lista de sesiones "75 kg · 5 5 5 5"; botón "En su lugar hiciste <alternativa> N vez/veces" si `doneInstead` devuelve algo. Sin datos: "Todavía no registraste este ejercicio."

- [ ] **Step 1: Escribir las pruebas que fallan**

```tsx
test('muestra última vez, hace un mes y la lista de sesiones con pesos con coma')
test('el aria-label del gráfico enumera cada sesión con su valor')
test('sin datos muestra el mensaje vacío y no dibuja el gráfico')
```

- [ ] **Step 2:** `npm test -- History` → FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** `npm test -- History` → PASS.
- [ ] **Step 5:** Commit `feat: historial por ejercicio`.

---

### Tarea 17: Instalable y sin conexión

**Files:**
- Modify: `vite.config.ts`, `index.html`, `src/app/main.tsx`, `src/app/routes/Home.tsx`
- Create: `public/icono.svg`, `pwa-assets.config.ts`, `e2e/sesion.spec.ts`
- Test: `e2e/sesion.spec.ts`

**Interfaces:**
- Consumes: todo lo anterior; `data/rutina-demo.csv` de la Tarea 20 (hasta tenerlo, el e2e usa `public/ejemplo-rutina.csv`).

Detalles: vite-plugin-pwa con `registerType: 'prompt'`, `workbox.navigateFallback: 'index.html'`, precarga de todos los recursos (incluidas las fuentes) y manifiesto `name: "Gimnasio"`, `short_name: "Gimnasio"`, `display: "standalone"`, `background_color` y `theme_color` `#0E141A`, `lang: "es-AR"`. Íconos generados con `@vite-pwa/assets-generator` (preset `minimal-2023`) desde `public/icono.svg`, más `apple-touch-icon` y `<meta name="apple-mobile-web-app-capable">` en `index.html`. Cuando hay versión nueva, guardar `pendingUpdate` en `meta`; Inicio la aplica (`updateServiceWorker(true)`) al montarse solo si no hay sesión abierta. Al arrancar, llamar a `navigator.storage?.persist?.()`.

- [ ] **Step 1: Escribir la prueba e2e que falla**

```ts
test('una sesión completa sobrevive a perder la conexión', async ({ page, context }) => {
  // ir a /rutinas, importar el CSV, empezar el día sugerido, tildar 3 series
  await context.setOffline(true)
  await page.reload()
  await expect(page.getByRole('heading', { name: /Lunes/ })).toBeVisible()
  // las 3 series siguen tildadas; tildar una más; ir a /cierre y terminar
  // Inicio sugiere el día siguiente
})
```

- [ ] **Step 2:** `npm run build && npm run e2e` → FAIL (sin service worker la recarga sin conexión no abre).
- [ ] **Step 3:** Implementar la configuración PWA.
- [ ] **Step 4:** `npm run build && npm run e2e` → PASS. Revisar en `dist/` que existan `manifest.webmanifest`, `sw.js` y los íconos.
- [ ] **Step 5:** Commit `feat: app instalable que funciona sin conexión`.

**Hito 2 cumplido:** lista para el gimnasio real.

---

### Tarea 18: Rutina completa

**Files:**
- Create: `src/app/routes/Routine.tsx`
- Test: `src/app/routes/Routine.test.tsx`

**Interfaces:**
- Consumes: `useActiveTree`, `formatWeight`.

Comportamiento (pantalla "Rutina completa" aprobada): "Rutina completa", "N días · M ejercicios" (y "semana N de M" si hay duración), botones de acceso rápido por día que desplazan hasta ese día, cada día con sus bloques y filas "nombre — series × reps · carga"; el segundo de cada par sangrado y en `power`; botón "Editar" que activa el modo edición de la Tarea 19. Sin rutina activa, el mismo mensaje que Inicio.

- [ ] **Step 1: Escribir las pruebas que fallan**

```tsx
test('lista todos los días con sus ejercicios y el acceso rápido lleva a cada día')
test('el segundo ejercicio de cada par se muestra sangrado como transferencia')
```

- [ ] **Step 2:** `npm test -- Routine` → FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** `npm test -- Routine` → PASS.
- [ ] **Step 5:** Commit `feat: pantalla de rutina completa`.

---

### Tarea 19: Editor

**Files:**
- Create: `src/app/routes/EditItem.tsx`
- Modify: `src/app/routes/Routine.tsx` (modo edición)
- Test: `src/app/routes/EditItem.test.tsx`, `src/app/routes/Routine.test.tsx`

**Interfaces:**
- Consumes: `RoutineRepo.getItem/updateItem/addItem/removeItem/moveItem`, `useOpenSession`.

Comportamiento (pantalla "Editor" aprobada): campos Nombre, Series (stepper, mínimo 1), Repeticiones, Tempo, Superserie (sueltos o los grupos del día, más "Nuevo grupo"), Carga objetivo, Descanso (botones 20 s, 45 s, 60 s, 90 s, 2 min, 3 min y "Otro" con campo en segundos), Nota técnica, Alternativas (quitar, agregar con nombre y nota opcional), "Quitar este ejercicio de la rutina" (pide confirmar dentro de la pantalla) y "Guardar cambios". Nombre vacío o series < 1 no deja guardar y lo dice junto al campo. En la Rutina completa, el modo edición agrega en cada fila subir, bajar y editar, y en cada día "Agregar ejercicio". Con una sesión abierta el modo edición no se activa y muestra "Terminá la sesión abierta para hacer esto".

- [ ] **Step 1: Escribir las pruebas que fallan**

```tsx
test('editar series y descanso y guardar actualiza el ejercicio')
test('nombre vacío no deja guardar y muestra "Poné un nombre"')
test('agregar una alternativa con nota la guarda como { name, note }')
test('subir y bajar reordena dentro del día')
test('con sesión abierta no se puede entrar al modo edición')
```

- [ ] **Step 2:** `npm test -- EditItem Routine` → FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** `npm test -- EditItem Routine` → PASS.
- [ ] **Step 5:** Commit `feat: editor de rutina`.

**Hito 3 cumplido:** versión completa.

---

### Tarea 20: Rutina de demostración en CSV v1, con alternativas

**Files:**
- Create: `scripts/xlsx_a_csv.py`, `data/rutina-demo.csv`
- Test: `src/domain/csv/rutinaDemo.test.ts`

**Interfaces:**
- Consumes: `parseRoutineCsv`.
- Fuente: una planilla `.xlsx` local (hojas LUNES a VIERNES; título en B2, aviso en B4; secciones en filas sin series; columnas B–H = ejercicio, series, reps, tempo, carga, descanso, notas).

Es la parte en Python: si Fran quiere practicar, escribe él el script siguiendo estas reglas, y si no, lo escribe quien ejecute el plan.

- [ ] **Step 1: Escribir la prueba que falla**

```ts
test('la rutina de demostración se importa sin errores y conserva sus 102 ejercicios', () => {
  const r = parseRoutineCsv(readFileSync('data/rutina-demo.csv', 'utf8'))
  expect(r.ok).toBe(true)
  expect(r.ok && r.draft.days.map(d => d.name)).toEqual(['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes'])
  expect(r.ok && r.draft.days.flatMap(d => d.items)).toHaveLength(102)
  expect(r.ok && r.draft.days.flatMap(d => d.items).every(i => i.alternatives.length >= 1)).toBe(true)
})
```

- [ ] **Step 2:** `npm test -- rutinaDemo` → FAIL.
- [ ] **Step 3:** Escribir `scripts/xlsx_a_csv.py <ruta.xlsx> <salida.csv>` con openpyxl. Reglas: `dia` = nombre de la hoja sin emoji, capitalizado; `titulo_dia` = lo que sigue a " — " en B2, capitalizado; `aviso_dia` = B4 sin "⚠️"; `bloque` = la sección sin emojis; prefijos `A1`/`A2 ↳` → `grupo` con la letra y nombre sin prefijo ni " (transferencia)"; `descanso_seg` desde el texto ("15-30 seg → A2" → 20, "2-3 min → A1" → 150, "2 min" → 120, "3 min" → 180, "90 seg" → 90, "—" → vacío; cualquier otro formato hace fallar el script nombrando la fila); "—" en tempo, carga o notas → vacío.
- [ ] **Step 4:** Correr `python3 scripts/xlsx_a_csv.py "<ruta>" data/rutina-demo.csv` y completar la columna `alternativas` de cada ejercicio: para cada salto, una opción sin impacto; para máquinas que pueden estar ocupadas, una opción con peso libre.
- [ ] **Step 5:** `npm test -- rutinaDemo` → PASS. Cambiar el e2e de la Tarea 17 para que importe este archivo y volver a correr `npm run build && npm run e2e` → PASS.
- [ ] **Step 6:** Commit `feat: rutina de demostración en CSV v1 con alternativas`.

---

### Tarea 21: Publicar e instalar en el iPhone

Esta tarea necesita a Fran para las cuentas; quien ejecute el plan prepara todo y le indica cada paso.

- [ ] **Step 1:** `gh auth status`. Si no hay sesión, Fran corre `gh auth login`. Luego `gh repo create app-gimnasio --private --source . --push`.
- [ ] **Step 2:** Fran entra a vercel.com → Add New → Project → importa `app-gimnasio`. Preset Vite, build `npm run build`, salida `dist`. Deploy.
- [ ] **Step 3:** Verificar en la URL de producción: abre Inicio, `/rutinas` recarga sin 404 (gracias a `vercel.json`), y Chrome DevTools → Application muestra el manifiesto y el service worker activos.
- [ ] **Step 4:** En el iPhone: abrir la URL en Safari → Compartir → "Agregar a inicio". Abrir desde el ícono, importar `data/rutina-demo.csv` (pasado al teléfono por AirDrop o Archivos), activar modo avión y comprobar que el lunes abre y se pueden tildar series.
- [ ] **Step 5:** Hacer el primer respaldo y guardarlo en Archivos.
