# App de gimnasio — Diseño de la primera versión

- **Fecha:** 15/10/2026 · **Revisado:** 20/10/2026 (datos solo en el teléfono, sin Supabase)
- **Estado:** aprobado por Fran
- **Pantallas aprobadas:** maquetas privadas, fuera del repositorio

## 1. Para qué existe

Fran entrena 5 días por semana con rutinas que hoy viven en planillas. En el gimnasio no quiere abrir Google Sheets ni links sueltos: quiere abrir la app, elegir el día y tener todos los ejercicios ahí, registrar lo que hace y saber qué sigue.

**Éxito de la primera versión:** Fran hace una semana completa de su rutina actual usando solo la app en su iPhone, con todas las series registradas, sin perder datos aunque no haya señal.

**Usuarios:** solo Fran, sin login. El código queda preparado para sumar una base en la nube y cuentas sin rehacer las pantallas.

## 2. Decisiones tomadas

| Tema | Decisión |
|---|---|
| Plataforma | App web instalable (PWA) en el iPhone, mobile first |
| Lenguaje | TypeScript en toda la primera versión. Python más adelante, para la generación con IA |
| Framework | Vite + React + React Router + Tailwind. Toda la app corre en el teléfono; no hay servidor |
| Datos | Base de datos interna del navegador del iPhone (IndexedDB, mediante Dexie). Sin Supabase |
| Respaldo | Exportar e importar un archivo con todos los datos, con recordatorio semanal |
| Publicación | GitHub + Vercel como sitio estático, despliegue automático |
| Sin señal | Funciona siempre: la app queda instalada y los datos están en el teléfono |
| Formato de importación | CSV, una fila por ejercicio, versión 1 |
| Registro por serie | Peso y repeticiones, precargados con lo de la vez anterior |
| Superseries | Definidas en el archivo y también armadas en el momento (solo para esa sesión) |
| Alternativas | Vienen en el archivo, con nota de cuándo usarlas |
| Extras de la v1 | Cronómetro de descanso, historial por ejercicio, editor de rutina |

**Por qué Vite y no Next.js:** sin servidor, Next.js no aporta nada y complica el funcionamiento sin señal en rutas con identificadores. Vite genera archivos estáticos que el service worker guarda completos. Las funciones Python de la etapa de IA se suman igual en Vercel, en la carpeta `api/`.

## 3. Alcance

### Entra en la primera versión
- Importar una rutina desde CSV, con el formato explicado en la app y un archivo de ejemplo.
- Validación del archivo con errores por fila; si hay errores no se guarda nada.
- Varias rutinas guardadas, una sola activa.
- Inicio con el día sugerido y la lista de días.
- Pantalla del día: bloques, ejercicios, series tildables con peso y repeticiones, ejercicio siguiente resaltado.
- Pares y superseries del archivo, que se alternan serie a serie.
- Juntar ejercicios en el momento y separarlos (solo para la sesión).
- Cambiar un ejercicio por una alternativa (solo para la sesión).
- Cronómetro de descanso automático al tildar una serie.
- Historial por ejercicio.
- Cierre de sesión con dolor de talón y rodilla de 0 a 10, opcional, y nota libre.
- Rutina completa de un vistazo.
- Editor: modificar, agregar, quitar y reordenar ejercicios.
- Exportar una rutina al mismo CSV.
- Respaldo completo: exportar e importar todos los datos, con recordatorio.
- Funcionamiento sin señal e instalación en la pantalla de inicio.

### Queda para después
- Base de datos en la nube y cuentas (Supabase u otra).
- Suplementos.
- Generación de rutinas con IA (en Python, usando la API key de Fran) y alternativas sugeridas por IA.
- Gráficos de progreso más allá del historial de un ejercicio.

## 4. Pantallas

Las pantallas aprobadas se revisaron en maquetas aparte. Resumen del comportamiento de cada una:

1. **Inicio.** Rutina activa, semana del plan si la rutina tiene duración, día sugerido con botón "Empezar" y lista de días con la fecha de la última vez que se hizo cada uno. Si hay una sesión abierta, el botón principal es "Seguir" y lleva a esa sesión. Si corresponde, muestra el recordatorio de respaldo (sección 7).
2. **Día en curso.** Encabezado con progreso y tiempo transcurrido. Aviso del día si lo tiene. Bloques terminados plegados. Cada ejercicio muestra series como casillas (hecha / la que sigue / pendiente), con peso y repeticiones precargados, tempo, carga objetivo, descanso, nota y acciones **Cambiar**, **Historial**, **Nota** y **Juntar con…**. La pantalla no se apaga mientras hay una sesión abierta.
3. **Descanso.** Cuenta regresiva, −15 s, +15 s, Saltar y lo que sigue.
4. **Cambiar ejercicio.** Lista de alternativas con su nota, más "Mantener".
5. **Juntar con…** Ejercicios del día que todavía no empezaron y no están en un grupo del archivo.
6. **Historial.** Última vez; "hace un mes" (la sesión más cercana a 30 días atrás, si existe); gráfico del peso de trabajo por sesión (el peso más alto registrado en ese ejercicio en cada sesión, últimas 12 sesiones); lista de sesiones y acceso a las alternativas hechas en su lugar. Si el ejercicio no tiene peso (peso corporal), el gráfico muestra repeticiones o duración.
7. **Cierre de sesión.** Resumen (duración, ejercicios hechos, cambios, lo que quedó sin hacer), dolor de talón y rodilla con botones − / +, nota.
8. **Rutina completa.** Todos los días, con acceso rápido por día. Solo lectura, con botón Editar.
9. **Mis rutinas.** Activa, anteriores (activar), importar, errores de importación, formato del archivo, y la sección **Respaldo** (exportar, importar, fecha del último respaldo).
10. **Editor de ejercicio.** Nombre, series, repeticiones, tempo, superserie, carga objetivo, descanso con botones rápidos, nota, alternativas, quitar ejercicio.

La sección Respaldo de Mis rutinas no está en las pantallas aprobadas; sigue el mismo estilo que el resto de esa pantalla.

## 5. Formato de importación (CSV versión 1)

Archivo de texto UTF-8, separado por comas, con una fila de encabezados y una fila por ejercicio. Los campos con comas van entre comillas, como en cualquier CSV.

| Columna | Obligatoria | Tipo | Regla |
|---|---|---|---|
| `dia` | sí | texto | Agrupa los ejercicios. El orden de los días es el de su primera aparición |
| `titulo_dia` | no | texto | Se toma el primero no vacío de cada día |
| `aviso_dia` | no | texto | Ídem |
| `bloque` | sí | texto | Sección dentro del día. El orden es el de su primera aparición en el día |
| `ejercicio` | sí | texto | |
| `series` | sí | entero ≥ 1 | |
| `reps` | sí | texto | "5", "8-10", "6 c/lado", "30 seg" |
| `tempo` | no | texto | |
| `carga` | no | texto | Peso objetivo libre ("Sem 1-2: 75 kg") |
| `descanso_seg` | no | entero ≥ 0 | Segundos. Vacío = sin cronómetro |
| `grupo` | no | texto | Filas **consecutivas** del mismo día con el mismo valor forman un par o superserie |
| `notas` | no | texto | |
| `alternativas` | no | texto | Varias separadas con `\|`. Cada una puede llevar una nota después de `::` |

Ejemplo de `alternativas`: `Sprint en bici 6 seg :: si preferís algo sin impacto | Kettlebell swing`.

**Reglas de validación** (cada error informa fila y columna; se muestran todos juntos):
- Faltan columnas obligatorias en el encabezado → error de archivo, sin detalle por fila.
- Columnas desconocidas → se ignoran y se avisa.
- Campo obligatorio vacío, `series` o `descanso_seg` no numéricos o fuera de rango → error en esa fila.
- Un `grupo` repetido en filas no consecutivas del mismo día → error: los grupos tienen que ir seguidos.
- Archivo vacío o sin filas de ejercicios → error.
- Con cualquier error no se guarda nada. Sin errores se muestra una vista previa (días, bloques y cantidad de ejercicios), se puede cargar la duración en semanas (opcional) y Fran confirma.

**Versión:** la v1 se reconoce por sus columnas. Una versión futura que agregue columnas obligatorias se detecta por su encabezado y conserva compatibilidad con archivos v1.

**Exportar** genera exactamente este formato, de modo que exportar e importar devuelve la misma rutina.

## 6. Reglas del dominio

Son funciones puras en TypeScript, sin pantallas ni base de datos, con pruebas automáticas.

- **Clave de ejercicio:** el nombre en minúsculas, sin tildes, sin espacios repetidos ni en los extremos. Con esa clave se busca el historial, en todas las rutinas.
- **Unidades del día:** un ejercicio suelto, un grupo del archivo o un grupo armado en la sesión. El orden es el del bloque y, dentro del bloque, el de la primera fila de cada unidad.
- **Orden dentro de un grupo:** serie 1 de cada ejercicio, luego serie 2 de cada uno, y así. Si los ejercicios tienen distinta cantidad de series, cuando uno se termina se siguen las del otro.
- **Lo que sigue:** la primera serie pendiente según ese orden. Fran puede tildar cualquier serie en cualquier orden; "lo que sigue" se recalcula siempre.
- **Descanso:** al tildar una serie arranca el cronómetro con el `descanso_seg` de ese ejercicio. En un grupo, el del primero es la pausa entre ejercicios y el del último es el descanso de la vuelta. Sin valor, no hay cronómetro.
- **Precarga:** para la serie *n* se usan el peso y las repeticiones de la serie *n* de la última sesión con la misma clave de ejercicio. Si esa sesión tuvo menos series, se usa su última serie. Sin historial: peso vacío y repeticiones tomadas de `reps` si empieza con un número ("6 c/lado" → 6; "8-10" → 8). Si `reps` es un tiempo ("30 seg", "2 min"), la serie registra duración en lugar de repeticiones.
- **Peso vacío** es válido (peso corporal, banda).
- **Cambiar ejercicio:** la sesión guarda qué ejercicio de la rutina se reemplazó y por cuál alternativa. Las series se registran con el nombre de la alternativa, así que van a su propio historial.
- **Juntar en el momento:** solo ejercicios del mismo día sin series hechas y que no estén en un grupo del archivo. Separar devuelve cada uno a su lugar original.
- **Día sugerido:** el siguiente al último día con sesión terminada, en el orden de la rutina, volviendo al primero después del último. Sin sesiones, el primero. En las rutinas que usan semanas cambia: ver el [diseño de la semana a mano](2026-12-29-semana-a-mano-design.md).
- **Semana del plan:** si la rutina tiene duración en semanas, semana = días desde que se activó ÷ 7, redondeado hacia abajo, más 1, con tope en la duración. Reemplazada: la semana se elige a mano y la cuenta por fecha quedó solo como propuesta, ver el [diseño de la semana a mano](2026-12-29-semana-a-mano-design.md).
- **Sesión abierta:** hay como máximo una. Abrir la app con una sesión abierta la retoma. Terminar la cierra con fecha y hora.

## 7. Datos

### Base local (IndexedDB con Dexie)

Todos los registros tienen `id` (UUID generado en el teléfono), `createdAt` y `updatedAt`. Así, cuando se sume una base en la nube, los datos ya tienen identificadores únicos y fechas para sincronizar; en ese momento se agrega el dueño de cada registro.

| Tabla | Campos propios | Índices |
|---|---|---|
| `routines` | `name`, `formatVersion`, `durationWeeks` (opcional), `isActive`, `activatedAt` | `isActive` |
| `routineDays` | `routineId`, `position`, `name`, `title`, `notice` | `routineId` |
| `routineItems` | `dayId`, `position`, `block`, `name`, `sets`, `reps`, `tempo`, `targetLoad`, `restSeconds`, `groupKey`, `notes`, `alternatives` (lista de `{name, note}`) | `dayId` |
| `sessions` | `routineId`, `dayId`, `startedAt`, `finishedAt`, `heelPain`, `kneePain` (0 a 10, opcionales), `notes`, `overrides` (`{swaps: {itemId: nombre}, joins: [[itemId, …]]}`) | `finishedAt`, `dayId` |
| `setLogs` | `sessionId`, `itemId` (opcional), `exerciseName`, `exerciseKey`, `setNumber`, `weightKg`, `reps`, `durationSeconds`, `doneAt` | `sessionId`, `[exerciseKey+doneAt]` |
| `meta` | `key`, `value` (por ejemplo, fecha del último respaldo) | `key` |

- Destildar una serie borra su registro.
- Borrar una rutina borra sus días y ejercicios; las sesiones y series se conservan, porque guardan el nombre del ejercicio.
- Los cambios de estructura de la base se hacen con las versiones de esquema de Dexie, que migran los datos existentes al abrir la app.
- Al primer arranque la app le pide al navegador almacenamiento persistente, para reducir el riesgo de que el sistema borre datos por falta de espacio.

### Respaldo completo
- **Exportar** genera un archivo JSON con `version`, `exportedAt` y todas las tablas. En iPhone se ofrece con la hoja de compartir (guardar en Archivos, mandarlo por mail o WhatsApp); donde no esté disponible, como descarga.
- **Importar** lee ese archivo, valida su estructura y muestra qué contiene (rutinas, sesiones, series). Al confirmar, **reemplaza** todos los datos del teléfono. No mezcla.
- **Recordatorio:** si pasaron 7 días desde el último respaldo y hubo sesiones nuevas desde entonces, Inicio muestra un aviso con el botón "Hacer respaldo".
- El CSV de rutina sigue existiendo para compartir y editar rutinas; el respaldo es para no perder el historial.

### Riesgo principal
Si se borra el ícono de la app de la pantalla de inicio, o se pierde el teléfono, se pierden los datos que no estén en un respaldo. Está aceptado, con el respaldo y el recordatorio como mitigación.

## 8. Arquitectura

### Capas

| Capa | Carpeta | Responsabilidad | Depende de |
|---|---|---|---|
| Dominio | `src/domain/` | Tipos y reglas de la sección 6, parser y validador del CSV, exportación, formato del respaldo | nada |
| Datos | `src/data/` | Interfaces de repositorio (rutinas, sesiones, historial, respaldo) y su implementación con Dexie. Las pruebas usan una IndexedDB simulada (fake-indexeddb) | Dominio |
| Pantallas | `src/app/` (rutas) y `src/components/` | Usan dominio y datos, nunca Dexie directo | Dominio, Datos |
| IA (después) | `api/` | Funciones Python en Vercel; la app les envía el historial que necesitan | — |

Sumar una base en la nube más adelante significa agregar otra implementación de los repositorios y una sincronización; el dominio y las pantallas no cambian.

### Funcionamiento sin señal
- Un service worker (vite-plugin-pwa) guarda todos los archivos de la app al instalarla y sirve `index.html` para cualquier ruta, así todas las pantallas abren sin conexión.
- Los datos están siempre en el teléfono: no hay nada que sincronizar.
- Cuando se publica una versión nueva, la app la descarga en segundo plano y la aplica en la próxima apertura, nunca en medio de una sesión.

### Pantalla encendida y cronómetro
- Mientras hay una sesión abierta se pide a la pantalla que no se apague. Si el navegador lo rechaza, la app sigue funcionando.
- El cronómetro calcula el tiempo restante desde una hora de fin guardada, así no se desfasa si la app queda en segundo plano.
- Al terminar, vibra donde el dispositivo lo permite y muestra el aviso en pantalla. En iPhone no hay aviso con la pantalla bloqueada; está aceptado.

## 9. Pruebas

- **Dominio (Vitest), escritas antes que el código:** parser y validador del CSV (archivos válidos, cada tipo de error, comillas, `::` en alternativas, exportar e importar devuelve lo mismo), orden de unidades y grupos, lo que sigue, descanso, precarga, cambios y juntar, día sugerido, semana del plan y validación del respaldo.
- **Datos (Vitest con fake-indexeddb):** repositorios Dexie, y respaldo exportado e importado devuelve los mismos datos.
- **Recorrido completo (Playwright, modo móvil):** importar la rutina de demostración, abrir el lunes, tildar series, recargar sin conexión, comprobar que todo sigue y terminar la sesión.

## 10. Publicación

- Repositorio en GitHub, conectado a Vercel como sitio estático.
- Cada cambio genera un link de prueba; la rama principal se publica sola.
- No hay variables de entorno ni secretos en la primera versión.

## 11. Orden de construcción

1. **Usable:** estructura del proyecto, base local, importar el CSV con validación, inicio, día, tildar con peso y repeticiones precargados, cierre de sesión, respaldo.
2. **Gimnasio real:** cronómetro, pantalla encendida, funcionamiento sin señal e instalación, historial, cambiar ejercicio, juntar en el momento.
3. **Completa:** editor, exportar CSV, rutina completa, semana del plan.

Además: la rutina de demostración convertida a CSV v1, con alternativas en todos los ejercicios.

## 12. Riesgos

| Riesgo | Mitigación |
|---|---|
| Se borra la app o se pierde el teléfono | Respaldo completo con recordatorio semanal |
| El sistema borra datos por falta de espacio | Almacenamiento persistente; instalada en la pantalla de inicio, Safari no aplica su limpieza de sitios sin uso |
| Sin aviso del cronómetro con el iPhone bloqueado | Pantalla encendida durante la sesión |
| Una versión nueva rompe datos guardados | Migraciones de esquema de Dexie con prueba; la actualización nunca se aplica en medio de una sesión |
| El formato CSV necesita cambiar | Versión detectada por encabezados; exportar e importar se prueban juntos |
