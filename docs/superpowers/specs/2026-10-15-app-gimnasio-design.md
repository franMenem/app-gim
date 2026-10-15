# App de gimnasio — Diseño de la primera versión

- **Fecha:** 15/10/2026
- **Estado:** pendiente de revisión de Fran
- **Pantallas aprobadas:** maquetas privadas, fuera del repositorio

## 1. Para qué existe

Fran entrena 5 días por semana con rutinas que hoy viven en planillas. En el gimnasio no quiere abrir Google Sheets ni links sueltos: quiere abrir la app, elegir el día y tener todos los ejercicios ahí, registrar lo que hace y saber qué sigue.

**Éxito de la primera versión:** Fran hace una semana completa de su rutina actual usando solo la app, con todas las series registradas, sin perder datos aunque se corte la señal.

**Usuarios:** al principio solo Fran, sin pantalla de login. La base de datos y el código quedan preparados para sumar cuentas y más usuarios sin rehacer nada.

## 2. Decisiones tomadas

| Tema | Decisión |
|---|---|
| Plataforma | App web instalable (PWA), mobile first |
| Lenguaje | TypeScript en toda la primera versión. Python más adelante, para la generación con IA |
| Framework | Next.js (App Router) + Tailwind |
| Datos | Supabase (Postgres) desde el arranque |
| Identidad | Sesión anónima de Supabase, sin pantalla de login |
| Publicación | GitHub + Vercel, despliegue automático |
| Sin señal | Lo que se registra se guarda primero en el teléfono y se sincroniza después |
| Formato de importación | CSV, una fila por ejercicio, versión 1 |
| Registro por serie | Peso y repeticiones, precargados con lo de la vez anterior |
| Superseries | Definidas en el archivo y también armadas en el momento (solo para esa sesión) |
| Alternativas | Vienen en el archivo, con nota de cuándo usarlas |
| Extras de la v1 | Cronómetro de descanso, historial por ejercicio, editor de rutina |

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
- Funcionamiento sin señal e instalación en la pantalla de inicio.

### Queda para después
- Suplementos.
- Generación de rutinas con IA (en Python, usando la API key de Fran) y alternativas sugeridas por IA.
- Login visible y cuentas reales.
- Gráficos de progreso más allá del historial de un ejercicio.

## 4. Pantallas

Las pantallas aprobadas se revisaron en maquetas aparte. Resumen del comportamiento de cada una:

1. **Inicio.** Rutina activa, semana del plan si la rutina tiene duración, día sugerido con botón "Empezar" y lista de días con la fecha de la última vez que se hizo cada uno. Si hay una sesión abierta, el botón principal es "Seguir" y lleva a esa sesión.
2. **Día en curso.** Encabezado con progreso y tiempo transcurrido. Aviso del día si lo tiene. Bloques terminados plegados. Cada ejercicio muestra series como casillas (hecha / la que sigue / pendiente), con peso y repeticiones precargados, tempo, carga objetivo, descanso, nota y acciones **Cambiar**, **Historial**, **Nota** y **Juntar con…**. La pantalla no se apaga mientras hay una sesión abierta.
3. **Descanso.** Cuenta regresiva, −15 s, +15 s, Saltar y lo que sigue.
4. **Cambiar ejercicio.** Lista de alternativas con su nota, más "Mantener".
5. **Juntar con…** Ejercicios del día que todavía no empezaron y no están en un grupo del archivo.
6. **Historial.** Última vez; "hace un mes" (la sesión más cercana a 30 días atrás, si existe); gráfico del peso de trabajo por sesión (el peso más alto registrado en ese ejercicio en cada sesión, últimas 12 sesiones); lista de sesiones y acceso a las alternativas hechas en su lugar. Si el ejercicio no tiene peso (peso corporal), el gráfico muestra repeticiones o duración.
7. **Cierre de sesión.** Resumen (duración, ejercicios hechos, cambios, lo que quedó sin hacer), dolor de talón y rodilla con botones − / +, nota.
8. **Rutina completa.** Todos los días, con acceso rápido por día. Solo lectura, con botón Editar.
9. **Mis rutinas.** Activa, anteriores (activar), importar, errores de importación y formato del archivo.
10. **Editor de ejercicio.** Nombre, series, repeticiones, tempo, superserie, carga objetivo, descanso con botones rápidos, nota, alternativas, quitar ejercicio.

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
- Con cualquier error no se guarda nada. Sin errores se muestra una vista previa (días, bloques y cantidad de ejercicios) y Fran confirma.

**Versión:** la v1 se reconoce por sus columnas. Una versión futura que agregue columnas obligatorias se detecta por su encabezado y conserva compatibilidad con archivos v1.

**Exportar** genera exactamente este formato, de modo que exportar e importar devuelve la misma rutina.

## 6. Reglas del dominio

Son funciones puras en TypeScript, sin pantallas ni base de datos, con pruebas automáticas.

- **Clave de ejercicio:** el nombre en minúsculas, sin tildes, sin espacios repetidos ni en los extremos. Con esa clave se busca el historial, en todas las rutinas.
- **Unidades del día:** un ejercicio suelto, un grupo del archivo o un grupo armado en la sesión. El orden es el del bloque y, dentro del bloque, el de la primera fila de cada unidad.
- **Orden dentro de un grupo:** serie 1 de cada ejercicio, luego serie 2 de cada uno, y así. Si los ejercicios tienen distinta cantidad de series, cuando uno se termina se siguen las del otro.
- **Lo que sigue:** la primera serie pendiente según ese orden. Fran puede tildar cualquier serie en cualquier orden; "lo que sigue" se recalcula siempre.
- **Descanso:** al tildar una serie arranca el cronómetro con el `descanso_seg` de ese ejercicio. En un grupo, el del primero es la pausa entre ejercicios y el del último es el descanso de la vuelta. Sin valor, no hay cronómetro.
- **Precarga:** para la serie *n* se usan el peso y las repeticiones de la serie *n* de la última sesión con la misma clave de ejercicio. Si esa sesión tuvo menos series, se usa su última serie. Sin historial: peso vacío y repeticiones tomadas de `reps` si empieza con un número ("6 c/lado" → 6; "8-10" → 8). Si `reps` es un tiempo ("30 seg"), la serie registra duración en lugar de repeticiones.
- **Peso vacío** es válido (peso corporal, banda).
- **Cambiar ejercicio:** la sesión guarda qué ejercicio de la rutina se reemplazó y por cuál alternativa. Las series se registran con el nombre de la alternativa, así que van a su propio historial.
- **Juntar en el momento:** solo ejercicios del mismo día sin series hechas y que no estén en un grupo del archivo. Separar devuelve cada uno a su lugar original.
- **Día sugerido:** el siguiente al último día con sesión terminada, en el orden de la rutina, volviendo al primero después del último. Sin sesiones, el primero.
- **Semana del plan:** si la rutina tiene duración en semanas (opcional, se carga al importar o en Mis rutinas), semana = días desde que se activó ÷ 7, redondeado hacia abajo, más 1, con tope en la duración.
- **Sesión abierta:** hay como máximo una. Abrir la app con una sesión abierta la retoma. Terminar la cierra con fecha y hora.

## 7. Datos

### Tablas en Supabase

Todas tienen `id uuid`, `owner_id uuid` (referencia al usuario de Supabase), `created_at` y `updated_at`. Los `id` de sesiones y series los genera el teléfono, así reintentar una subida no duplica nada.

| Tabla | Columnas propias |
|---|---|
| `routines` | `name`, `format_version`, `duration_weeks` (opcional), `is_active`, `activated_at` |
| `routine_days` | `routine_id`, `position`, `name`, `title`, `notice` |
| `routine_items` | `day_id`, `position`, `block`, `name`, `sets`, `reps`, `tempo`, `target_load`, `rest_seconds`, `group_key`, `notes`, `alternatives` (jsonb: lista de `{name, note}`) |
| `sessions` | `routine_id`, `day_id`, `started_at`, `finished_at`, `heel_pain`, `knee_pain` (0 a 10, opcionales), `notes`, `overrides` (jsonb: `{swaps: {itemId: nombre}, joins: [[itemId, …]]}`) |
| `set_logs` | `session_id`, `item_id` (opcional), `exercise_name`, `exercise_key`, `set_number`, `weight_kg`, `reps`, `duration_seconds`, `done_at`, `deleted_at` (destildar una serie la marca como borrada) |

- Un índice único parcial asegura una sola rutina activa por usuario.
- Índice en `set_logs (owner_id, exercise_key, done_at)` para el historial.
- Borrar una rutina borra sus días y ejercicios; las sesiones y series se conservan, porque guardan el nombre del ejercicio.
- La estructura se versiona como migraciones SQL en `supabase/migrations/`.

### Seguridad
Seguridad por fila en todas las tablas: cada usuario solo lee y escribe filas con su `owner_id`. La clave pública de Supabase va en el cliente; ninguna clave de servicio va al teléfono.

### Identidad
- Al primer arranque se crea una sesión anónima de Supabase.
- Más adelante, esa sesión se vincula a un email o a Google y conserva todos los datos.
- **Riesgo aceptado:** si se borran los datos del navegador antes de tener cuenta real, se pierde el acceso a lo guardado. Mitigación: exportar a CSV y, cuando haya historial, sugerir crear la cuenta.

## 8. Arquitectura

### Capas

| Capa | Carpeta | Responsabilidad | Depende de |
|---|---|---|---|
| Dominio | `src/domain/` | Tipos y reglas de la sección 6, parser y validador del CSV, exportación | nada |
| Datos | `src/data/` | Interfaces de repositorio (rutinas, sesiones, historial) y sus implementaciones: Supabase, local (IndexedDB) y una falsa para pruebas. Cola de sincronización | Dominio |
| Pantallas | `src/app/`, `src/components/` | Rutas y componentes. Usan dominio y datos, nunca Supabase directo | Dominio, Datos |
| IA (después) | `api/` | Funciones Python en Vercel | Datos vía Supabase |

### Funcionamiento sin señal
- Un service worker deja la app instalada y precarga sus archivos.
- La rutina activa se guarda también en el teléfono (IndexedDB) cada vez que se carga o cambia.
- Tildar, destildar o corregir una serie, o cerrar la sesión, se guarda primero en el teléfono y entra a una cola de envíos.
- La cola se procesa en orden al tildar, al volver la conexión y al abrir la app. Si un envío falla, se reintenta con espera creciente. Al ser un solo usuario, si un mismo registro cambió en dos lugares gana el de `updated_at` más nuevo.
- La pantalla muestra un indicador discreto cuando hay envíos pendientes.

### Pantalla encendida y cronómetro
- Mientras hay una sesión abierta se pide a la pantalla que no se apague. Si el navegador lo rechaza, la app sigue funcionando.
- El cronómetro calcula el tiempo restante desde una hora de fin guardada, así no se desfasa si la app queda en segundo plano.
- Al terminar, vibra donde el dispositivo lo permite y muestra el aviso en pantalla. En iPhone no hay aviso con la pantalla bloqueada; está aceptado.

## 9. Pruebas

- **Dominio (Vitest), escritas antes que el código:** parser y validador del CSV (archivos válidos, cada tipo de error, comillas, `::` en alternativas, exportar e importar devuelve lo mismo), orden de unidades y grupos, lo que sigue, descanso, precarga, cambios y juntar, día sugerido y semana del plan.
- **Datos (Vitest):** la cola de sincronización contra el repositorio falso (orden, reintentos, sin duplicados) y el repositorio local.
- **Recorrido completo (Playwright, modo móvil):** importar la rutina de demostración, abrir el lunes, tildar series, cortar la conexión, recargar, comprobar que todo sigue, reconectar y comprobar que se sube. Corre con el repositorio falso, sin red.
- **Supabase:** las migraciones y la seguridad por fila se prueban contra el proyecto de desarrollo con un script de verificación.

## 10. Entornos y publicación

- Repositorio en GitHub, conectado a Vercel.
- Cada cambio genera un link de prueba en Vercel, que usa el proyecto **de desarrollo** de Supabase.
- La rama principal se publica sola y usa el proyecto **de producción** de Supabase.
- Las claves de Supabase van como variables de entorno en Vercel.
- **Pausa del plan gratis:** un proyecto de Supabase sin uso durante una semana se pausa. Una tarea programada diaria de Vercel hace una consulta liviana para mantenerlo activo.

## 11. Orden de construcción

1. **Usable:** estructura del proyecto, migraciones, sesión anónima, importar el CSV con validación, inicio, día, tildar con peso y repeticiones precargados, cierre de sesión.
2. **Gimnasio real:** cronómetro, pantalla encendida, funcionamiento sin señal con cola de envíos, instalación en el celular, historial, cambiar ejercicio, juntar en el momento, tarea para que Supabase no se pause.
3. **Completa:** editor, exportar, rutina completa, semana del plan.

Además: la rutina de demostración convertida a CSV v1, con alternativas en todos los ejercicios.

## 12. Riesgos

| Riesgo | Mitigación |
|---|---|
| Se pierde la sesión anónima | Exportar a CSV; sugerir cuenta real cuando haya historial |
| Sin aviso del cronómetro con el iPhone bloqueado | Pantalla encendida durante la sesión |
| Supabase gratis se pausa | Tarea diaria en Vercel; el modo sin señal disimula la pausa |
| Safari borra datos de sitios web sin uso | Instalada en la pantalla de inicio esa limpieza no aplica; igual, lo importante está en Supabase |
| El formato CSV necesita cambiar | Versión detectada por encabezados; exportar e importar se prueban juntos |
