# RM y progresiones — diseño y plan

Fecha: 28/12/2026 · Estado: aprobado · Ticket: FUN-3
Se apoya en: diseño v1 (15/10), nube (26/12), cuentas (28/12). Cambia una regla de v1: con porcentaje y RM cargado, el peso precargado sale del RM y no de la última sesión; y con porcentaje, las repeticiones salen de la rutina.

RM: el peso máximo que se puede levantar una sola vez en un ejercicio.

## 1. Qué se busca

1. Ver cómo progresan los pesos y el RM de cada ejercicio, sin tener que abrir un entrenamiento.
2. Cargar el RM de cada ejercicio, a mano o aceptando el que estima la app.
3. Si la rutina dice "75%", ver y precargar los kilos, y que cambien solos al cambiar el RM.

**Éxito:** con "75%" en la rutina y un RM de 61 kg, las series aparecen con 45 kg. Al confirmar un RM de 64 kg pasan a 47,5 sin tocar la rutina, también en el otro dispositivo.

**Sería un fracaso aunque funcione:** que los kilos cambien sin que la persona lo haya confirmado; que un kilo mal calculado se registre de un toque sin que se vea de dónde sale; que cerrar un entrenamiento se llene de preguntas.

**Queda afuera:** porcentaje distinto en cada serie; calcular el lastre sumando el peso corporal; conservar historial y RM al renombrar un ejercicio; sugerir subir de peso; avisos de suplementos (FUN-7).

## 2. Decisiones

| Tema | Decisión | De quién |
|---|---|---|
| Porcentajes | Uno por ejercicio o por semana, en la columna `carga`: "75%" o "Sem 1-2: 70% · Sem 3-4: 75%" | Fran |
| Dónde se ve | Pestaña nueva "Progreso", entre Rutina y Mis rutinas | Fran |
| Confirmación | La app propone; el RM cambia solo si la persona lo acepta | Fran (ticket) |
| Más de 10 repeticiones | Se avisa que es menos preciso | Fran (ticket) |
| Los kilos no se guardan | Se calculan al mostrar, con el RM vigente. Lo ya registrado no cambia nunca | Diseño |
| Historial de RM | Cada RM cargado es una fila; vale la más nueva. Borrar la última vuelve a la anterior | Diseño |
| Solo se propone subir | Una serie cómoda estima de menos: no prueba que el RM haya bajado. Para bajarlo, a mano | Diseño |
| Redondeo | Al múltiplo de 2,5 kg más cercano; por debajo de 10 kg, a 1 kg | Diseño |

## 3. Enfoques considerados

- **Leer el porcentaje del texto de `carga` y calcular al mostrar (elegido).** No cambia el formato del archivo, las filas de la rutina ni el servidor para rutinas. Cambiar el RM actualiza todo sin escribir nada. A cambio, el texto tiene que seguir una forma estricta; lo que no la sigue se muestra como hoy.
- **Columna y campo nuevos `porcentaje`.** Más explícito, pero suma columna al CSV y campo a `routineItems`. Además, una app nueva contra un servidor sin actualizar perdería el campo sin aviso.
- **Escribir los kilos en la rutina al cambiar el RM.** Se pierde el porcentaje original, choca con el editor bloqueado durante una sesión y reescribe muchas filas que se sincronizan enteras.

## 4. Reglas

### 4.1 Porcentaje (`src/domain/load.ts`)

`parseLoad(text)` devuelve un porcentaje fijo, una lista por semanas, o `text` (nada que calcular).

- Porcentaje: `75%`, `72,5 %`, `70-75%`, `70%-75%`, con "RM" o "1RM" opcional al final, solo o con "de" o "del" ("75% del 1RM"). De 1 a 120. Nada más en el tramo.
- Semanas: `Sem 1:`, `Sem 1-2:`, `Semana 3:`, `Semanas 3-4:`, sin distinguir mayúsculas. Entre tramos vale `·`, `;`, `|`, `/`, `,`, espacio o salto de línea. En rangos y semanas, `-` y `–` valen igual.
- Si ningún tramo es un porcentaje ("Sem 1-2: 60 kg · Sem 3-4: 65 kg"), todo es `text`.
- Un rango al revés (`Sem 4-3`) o dos tramos que pisan la misma semana (`Sem 1-4` y `Sem 4-6`) dejan todo como `text`: no se sabe qué se quiso decir.
- Un tramo que no es un porcentaje ("Sem 5: 70 kg") vale como texto solo para esa semana.
- "RPE 7", "75 kg", "bajar 10%", "RPE 8 (75%)": texto. Se prefiere no calcular antes que calcular mal.
- Rango: se muestran los dos ("42,5 a 45 kg") y se precarga el más bajo.

La semana sale de `planWeek`. En Día y Descanso se cuenta con `session.startedAt`, para que no cambie a mitad de una sesión; en el resto, con hoy.

`plannedLoad(item, week, max)` da uno de estos resultados:

| Resultado | Cuándo | Qué se ve | Qué se precarga |
|---|---|---|---|
| `none` | No hay porcentaje, o no hay para esta semana | "Objetivo …", como hoy | Última sesión, como hoy |
| `noWeek` | Es por semanas y la rutina no tiene duración | "Objetivo …" y "Poné la duración de la rutina en Mis rutinas para saber qué semana es" | Peso de la última sesión; repeticiones de la rutina |
| `noMax` | Hay porcentaje y falta el RM | "Objetivo 75% · Falta tu RM para calcular los kilos" y botón "Cargar RM" | Peso de la última sesión; repeticiones de la rutina |
| `ready` | Hay porcentaje y RM | "45 kg" destacado y "75% de tu RM de 61 kg" | Esos kilos en todas las series; repeticiones de la rutina |

Con porcentaje para hoy (`noWeek`, `noMax` o `ready`), las repeticiones o la duración salen de la rutina (`parseReps`; de un rango, el primer número) y no de la última sesión; si la rutina no trae un número ("AMRAP"), quedan las de la última sesión. `prefillFor` recibe como cuarto parámetro opcional el resultado de `plannedLoad`. Lo usan sus tres llamadores: `Day.tsx` (al mostrar y al tildar) y `Rest.tsx`, que hoy no recalcula durante el descanso y pasa a hacerlo si cambia el RM.

**Ejercicio cambiado por una alternativa:** se usa el RM de lo que se está haciendo (`effectiveName`). Sin RM de la alternativa, es `noMax`.

### 4.2 Estimación (`src/domain/rm.ts`)

- Fórmula de Epley: `peso × (1 + repeticiones / 30)`, hacia abajo al medio kilo. Con 1 repetición, el peso tal cual.
- Cuentan las series con peso mayor a 0, de 1 a 20 repeticiones y sin duración.
- Vale la estimación más alta entre las de 1 a 10. Si no hay ninguna, la más alta entre las de 11 a 20, marcada `rough`. Excepción: si en una de 11 a 20 se levantó más peso que lo que da la estimación de 1 a 10 (una serie liviana corta y otra pesada larga), vale la de 11 a 20, con `rough`.
- El RM está en los mismos kilos que se anotan: por mancuerna si se anota por mancuerna, solo el lastre si se anota el lastre.

`proposalFor(sets, current, now)` propone si la estimación supera al RM vigente. Mira solo las series hechas después de cargarlo (`doneAt > setAt`); sin RM, las de los últimos 90 días. Así, después de bajar el RM a mano no insiste con marcas viejas.

### 4.3 Cuándo se propone

- **En la pantalla del ejercicio:** siempre que haya propuesta. Con `rough` agrega: "Con más de 10 repeticiones el cálculo es menos preciso."
- **Al terminar la sesión:** solo con las series de la sesión que se cierra, nunca con `rough`, y solo en ejercicios que ya tienen RM o que llevan porcentaje en la rutina. Lo que se hizo en lugar de un ejercicio con porcentaje cuenta como que lo lleva. El resto no pregunta nada.

## 5. Pantallas

Maquetas: artifact privado "RM y progresiones" (seis pantallas). Los textos de acá mandan sobre el dibujo.

**Progreso (`/progreso`).** Tres grupos:
- "En tu rutina": ejercicios de la rutina en uso con algún peso anotado, RM o porcentaje, en el orden de la rutina y sin repetir.
- "Otros que hiciste": con peso o RM y fuera de la rutina, del más reciente al más viejo. Sin rutina en uso, va todo en un solo grupo, "Tus ejercicios".
- "Sin pesos todavía · N ejercicios": plegado, el resto de la rutina.

Cada fila es un enlace a `/historial/:key`. Muestra la última vez ("55 kg × 5 · dom 27 dic", o "Todavía no lo hiciste"), el cambio contra la sesión de hace un mes que ya calcula `summarizeHistory` y, a la derecha, "RM 61 kg" o "Cargar RM". El cambio dice "+5 kg desde el 30 nov" en verde, "−5 kg desde el 30 nov" en gris o "Igual que el 30 nov". Si no hay una sesión anterior distinta de la última, o a alguna de las dos le falta el peso, no se muestra cambio. Vacía: "Cuando anotes pesos en tus series, acá vas a ver cómo progresa cada ejercicio."

**Menú de abajo.** Esta función suma "Progreso" y FUN-5, "Comida": son cinco, y tienen que entrar a 320 px (64 px cada una), con "Mis rutinas" entero, en un renglón y sin cortarse. La lista sigue siendo un arreglo al que se le agrega un elemento.

**Ejercicio (`/historial/:key`).** Suma, sobre lo que hay:
- Tarjeta "Tu RM": kilos, "Desde el 14 dic · estimado" o "· a mano", y "Cambiar". Sin RM: "Todavía no cargaste tu RM" y "Cargar RM". Si hay propuesta: "Con tu serie de 55 kg × 5 del dom 27 dic, tu RM sería de 64 kg." y "Usar 64 kg", que abre la hoja con ese valor.
- Selector "Peso" / "RM estimado" en el gráfico, si hay alguna estimación. Arranca en Peso. En RM se ve una estimación por sesión, una línea punteada con el RM vigente y "Si en la serie te sobraban repeticiones, tu RM real es más alto." Si algún punto es `rough`, se suma el aviso de 4.3.
- Lista "Tus RM", con borrar en dos toques: el tacho muestra "¿Borrar este RM?" con "Borrar" y "Cancelar" en la misma fila.
- La tarjeta y la hoja andan también sin sesiones registradas. El nombre sale de la última serie; si no hay, del último RM, y si no, de donde sale hoy.

**Hoja del RM.** Título "Tu RM de …". Explica: "Es el peso máximo que podés levantar una sola vez. Usá los mismos kilos que anotás en las series. Si no lo sabés, usá el estimado: no hace falta probar tu máximo." Tiene el campo "RM (kg)" y, con propuesta, "Estimado con 55 kg × 5"; si es `rough`, debajo va el mismo aviso de 4.3. "Usar 64 kg" y "Cargar RM" traen el estimado (vacío si no hay); "Cambiar" trae el RM vigente, y ahí no se muestra el estimado. Si la rutina en uso tiene ese ejercicio con porcentaje: "Tu carga de esta semana (75%) pasa de 45 a 47,5 kg." o, sin RM previo, "Tu carga de esta semana (75%) va a ser de 47,5 kg." Hay un renglón por porcentaje distinto. Desde el Día y el Cierre se usa el porcentaje del ejercicio de la sesión, también si se cambió por una alternativa. Botones "Guardar RM" y "Cancelar". Va anclada arriba, como `SetEditor`, para que el teclado no la tape. Un valor inválido, 0 o mayor a 1000: "Escribí el RM con números, por ejemplo 72,5." Si se guarda el número estimado sin tocarlo, `source` es `estimated`; si no, `manual`.

**Día.** La tarjeta muestra lo de la tabla de 4.1. "Cargar RM" abre la hoja; al guardar, las series sin hacer pasan a los kilos nuevos.

**Cierre.** Sección "¿Actualizás tu RM?" entre el resumen y las preguntas, solo si hay algo que proponer. Una tarjeta por ejercicio: "61 → 64 kg" (o "64 kg" si no tenía), "Estimado con 55 kg × 5", el efecto en la carga, y "Actualizar" / "Ahora no". "Actualizar" guarda en el momento y deja "RM actualizado a 64 kg" con "Deshacer", que borra esa fila. "Ahora no" saca la tarjeta. No hace falta responder para terminar.

**Rutina.** Bajo la carga: "Esta semana: 45 kg" si es por semanas, "Con tu RM: 45 kg" si es fija, o "Falta tu RM: cargalo en Progreso".

**Editar ejercicio.** Ayuda bajo "Carga objetivo": "Puede ser un porcentaje de tu RM: 75% o Sem 1-2: 70% · Sem 3-4: 75%."

**Importar CSV.** Avisos que no frenan: si `carga` tiene un "%" que no se entiende, `Fila N · No entendí el porcentaje de "…". Se muestra como texto.`; si el "%" está en `reps`, `Fila N · El porcentaje va en la columna carga.`; si `carga` es un número suelto mayor a 0 y hasta 1,2 (lo que guarda una planilla cuando se tipea 75%), `Fila N · "0.75" parece un porcentaje: escribilo como 75%.` El README y la descripción de la columna explican la forma.

## 6. Datos

```ts
export type ExerciseMax = Stamped & { exerciseName: string; exerciseKey: string; weightKg: number; source: 'manual' | 'estimated'; setAt: string }
```

Tabla local `exerciseMaxes: 'id, exerciseKey'`; id con `newId()`. Vigente: el `setAt` más nuevo y, a igualdad, el `id` mayor. Al guardar, `setAt` es la hora actual o 1 ms más que el del vigente, lo que sea mayor: corregir un RM siempre tiene efecto aunque el reloj del otro dispositivo adelante. Dos dispositivos que confirman a la vez dejan dos filas y vale la última. `source` se valida como texto en los dos lados, para poder sumar valores.

**Migración `004_exercise_maxes.sql`:** `owner_id`, `id`, `exercise_name`, `exercise_key`, `weight_kg double precision`, `source`, `set_at timestamptz(3)`, todas `not null`, más las cuatro comunes; clave `(owner_id, id)` e índice `(owner_id, rev)`, sin claves foráneas.

**Base local, versión 3:** crea la tabla. Una app sin actualizar ignora las filas de tablas que no conoce pero avanza el cursor, y una página vieja que quedó abierta puede volver a escribirlo después de actualizar la base. Por eso la clave del cursor en `meta` lleva las tablas sincronizadas (`CURSOR_KEY`, en `track.ts`): sin cursor propio se baja todo desde 0, que recupera lo ignorado y no duplica. Sumar una tabla a `SYNCED_TABLES` alcanza; no hace falta borrar nada al actualizar.

Cuidados al sumarla a `SYNCED_TABLES`:

| Lugar | Qué pasa si no se toca | Qué se hace |
|---|---|---|
| `track.ts`, `annotateExisting` | El paso de la versión 1 a la 2 busca una tabla que todavía no existe y la base no abre | Lista fija con las cinco originales |
| `apply.ts`, borrados | Un borrado de RM se trata como de rutina y falla | Limitar esa rama a las tres tablas de rutinas |
| `engine.ts` | No compila | `PUT_ORDER` 8; el borrado va con los de rango 2 |
| `backup.ts` | Un respaldo viejo se rechaza por no traer la tabla | Opcional: si falta, vale; si está, se valida |
| `backupService.ts` | Restaurar un respaldo viejo falla o borra los RM | Si falta, la tabla no se toca, ni sus filas ni sus anotaciones pendientes (tampoco en la limpieza de `outbox` sin cuenta) |
| `backupService.ts`, `exportBackup` | El respaldo sale sin los RM y nada lo avisa: la lista de tablas está escrita a mano | Incluirla siempre, con prueba de exportar y restaurar |
| `test_validacion.py` | Exige la tabla en un respaldo viejo | Ese respaldo no se regenera: se comprueban las tablas que trae |

El traspaso entre cuentas ya recorre `SYNCED_TABLES`: los RM viajan con lo demás. No se cuentan para ofrecerlo: una base que tenga solo RM, sin rutinas ni series, no lo ofrece. Es un límite aceptado, porque sin cuenta no se pueden cargar. El borrado de cuenta usa `TABLES` del servidor.

**Orden de merge previsto:** cartel de actualizar y dibujos, esta rama (base local 3, migración 004), avisos (4 y 005), comida (5 y 006). Si otra entra antes, se renumera antes del PR: un teléfono que ya pasó a la versión 4 no corre después una versión 3 agregada. Al integrar `cartel-actualizar`, `/progreso` se suma a la lista de secciones de `UpdateBanner.tsx`.

`MaxRepo`: `list()`, `forExercise(key)`, `add({ exerciseName, weightKg, source })`, `remove(id)`. Hooks: `useCurrentMaxes()` (mapa de clave a RM vigente) y `useExerciseMaxes(key)`. Si no se pueden leer, el Día abre igual, sin kilos calculados. `HistoryRepo.allLogs()` trae todas las series para Progreso, así "la última vez" es la misma que en la pantalla del ejercicio.

## 7. Casos

| Situación | Qué pasa |
|---|---|
| Sin señal | Todo anda; el RM se sincroniza después |
| Llega un RM nuevo durante una sesión | Las series sin hacer cambian de kilos; las hechas, no |
| La semana actual no figura en la carga | `none`: se ve el texto y se precarga la última vez |
| Mismo ejercicio dos veces con distinto porcentaje | Comparten el RM; cada uno calcula lo suyo |
| Ejercicio sin peso (banda, peso corporal) | Sin estimación ni preguntas |
| Dominadas o fondos con lastre | El RM es solo del lastre y la estimación queda corta. Solo pregunta al cerrar si se le cargó un RM. Se deja anotado como límite |
| Se cargó un RM desde un dispositivo con la hora adelantada | Las propuestas esperan a que pase esa hora. Límite aceptado |
| Se borra el único RM | Vuelve a "Falta tu RM" |
| Renombrar un ejercicio | Arranca sin historial ni RM, como hoy con el historial |
| App nueva y servidor sin migrar | La sincronización falla hasta migrar. Por eso se migra antes de publicar |

## 8. Plan

Cada tarea: prueba primero, solo los archivos de prueba que toca, un commit.

1. **Dominio.** `load.ts`, `rm.ts`, `prefill.ts`. Pruebas de tabla con cada forma de 4.1, bordes de redondeo (9,9; 10; 11,25), 1, 10, 11, 20 y 21 repeticiones, y `proposalFor` antes y después de `setAt`.
2. **Datos en la app.** Tipo, base versión 3, sincronización, respaldo, repositorio y hooks. Pruebas: abrir una base en versión 1 y otra en 2 con datos; el cursor que escribe una versión vieja no se usa; respaldo viejo que no toca los RM; borrado remoto; la tabla en las corridas al azar.
3. **Servidor.** Migración 004, modelo, `TABLES`, pruebas de ida y vuelta, borrado, y aislamiento entre cuentas.
4. **Hoja del RM, Día y Descanso.**
5. **Pantalla del ejercicio y gráfico.** `HistoryChart` recibe título y línea de referencia opcionales; el eje incluye la referencia y la etiqueta del último punto no se corta arriba.
6. **Progreso.** Función pura `progressGroups`, pantalla, ruta y pestaña.
7. **Cierre, Rutina, Editar, CSV y README.**
8. **Navegador.** Recorrido: importar con porcentaje, cargar el RM, ver los kilos, registrar, aceptar la propuesta, ver los kilos nuevos y verlos en un segundo dispositivo. Capturas a 390 y 320 px; el menú, también con cinco pestañas a 320. `playwright.config.ts` acepta el puerto por variable, con 4173 por defecto.

Después: suite completa, revisión de todo el cambio por alguien que no lo vio, arreglos, y parar antes del push.

**Publicar (con OK de Fran en el momento):** primero la migración 004 en Neon, que no afecta a la versión publicada; después el merge.

**Volver atrás:** no se publica la versión anterior. Se publica una que saca las pantallas y los kilos calculados pero conserva la base versión 3 y la tabla en la sincronización, el respaldo y el servidor. Con la versión anterior, un RM pendiente de subir trabaría toda la sincronización de ese teléfono: `nextBatch` pide una tabla que esa versión no declara. Por eso los datos (tareas 2 y 3) van en commits separados de las pantallas.

## 9. A criterio de quien construye

Nombres internos, reparto en componentes, íconos y espaciados, dentro del estilo actual: controles de 44 px o más, campos de 16 px o más, coma decimal y voseo.

## 10. Revisión

| Ronda | Graves | Altos | Medios | Bajos | Lo principal |
|---|---|---|---|---|---|
| 1 | 0 | 2 | 6 | 3 | Volver a la versión anterior trababa la sincronización; Progreso comparaba una sesión consigo misma. Se aceptó todo menos contar los RM para ofrecer un traspaso: sin cuenta no se pueden cargar |
| 2 | 0 | 0 | 2 | 7 | Progreso podía mostrar otra "última vez" que la pantalla del ejercicio; faltaba el aviso de más de 10 repeticiones en la hoja. Se aceptó todo. Corte normal |

**Revisión del código (29/12), todo arreglado:**
- Un toque doble en "Cargar RM" o "Usar N kg" guardaba el estimado: la hoja ignora guardar y el toque afuera al abrirse.
- Un lookbehind impedía abrir la app en Safari anterior a 16.4; una prueba recorre `src/` para que no vuelva.
- Una página vieja podía reescribir el cursor y dejar afuera los RM para siempre: el cursor lleva ahora las tablas en la clave (§6).
- Menores: la pantalla del ejercicio abre sin poder leer los RM; el Día registra lo que muestra; guardar sin cambios no crea filas; semanas superpuestas son `text`; restaurar cuenta los RM; el foco sigue al borrar y al cerrar la hoja.

**29/12, pedido de Fran después de probar:** con porcentaje, las repeticiones salen de la rutina (4.1).
