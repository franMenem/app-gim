# Avisos y suplementos: diseño y plan

Fecha: 28/12/2026. Pedido: FUN-7. Dibujos: siete pantallas en un lienzo privado de Fran ("Avisos y suplementos").

## Qué se busca

Que la app avise en el iPhone a la hora elegida, con la app cerrada. El caso principal son los suplementos.

1. Cada persona arma sus avisos: nombre, hora y días de la semana.
2. A esa hora llega una notificación, una sola vez (decisión de Fran). Al tocarla se abre la app en ese aviso.
3. "Tomado" se marca desde el aviso, desde Hoy o desde Avisos, también sin señal, y queda en el historial.
4. Un aviso se puede pausar o borrar, y todos se apagan de una vez en ese teléfono.
5. La hora es la del teléfono de cada persona.

Fuera de alcance: volver a avisar si no se marcó, alarma que suena hasta apagarla, botones dentro de la notificación (iOS no
los tiene), stock de suplementos, avisos de RM (FUN-3), dosis como dato aparte (va en el nombre: "Creatina 5 g").

## Lo que se averiguó

| Tema | Qué dice | Fuente |
|---|---|---|
| Schedules, plan gratis | Como mucho cada 15 minutos, y arranca en cualquier momento de los 15 siguientes. 5.000 corridas por mes | [1] |
| Cron Jobs, plan gratis | Una vez por día, dentro de la hora | [2] |
| Queues, plan gratis | En beta. Un millón de operaciones por mes. Un mensaje puede esperar hasta 7 días. No dice con qué precisión sale | [3] [4] |
| Mensajes y publicaciones | Un mensaje lo atiende la publicación que lo mandó, aunque ya haya otra más nueva | [4] |
| Publicaciones viejas | Se guardan 30 días, y siempre las 3 últimas de producción | [5] |
| iPhone | iOS 16.4 o más, app instalada, permiso pedido desde un toque. No hace falta cuenta de desarrollador | [6] |
| Aviso sin mostrar | Cada mensaje tiene que mostrar una notificación; si no, Safari da de baja la suscripción | [7] [8] |
| Formato declarativo | Desde iOS 18.4 el sistema muestra la notificación aunque falle el service worker. En los anteriores la muestra el service worker, con el mismo mensaje | [7] |
| Reintentos de la cola | Con la demora pedida las primeras 32 entregas; después la cola los espacia a su criterio | [3] |
| Botones, `tag` y `pushsubscriptionchange` | Safari de iPhone no los tiene: no se puede juntar repetidos en el teléfono ni enterarse de que cambió la suscripción | [9] [10] |
| Apple | Mensaje de hasta 4 KB; 410 = suscripción vencida; la firma dura hasta 24 horas y lleva un contacto que puede ser una dirección `https:` | [8] |
| Neon gratis | 100 horas de cómputo por mes; se duerme a los 5 minutos sin uso | [11] |

Dos cosas salieron de armar una copia del proyecto con `vercel build`, sin publicar:

- La forma documentada para Python (`[[tool.vercel.subscribers]]` en `pyproject.toml`) **se ignora sin aviso** en este
  proyecto, porque está configurado como Vite.
- Una función `api/*.py` con `experimentalTriggers` en `vercel.json` sí queda armada, con su cola y su horario. Admite una
  sola cola por función. Vercel le pone a esa función un nombre de grupo que sale de la ruta del archivo
  (`api/cola.py` → `api_Scola_Dpy`).
- `vercel-queue`, `pywebpush` y `tzdata` se instalan con Python 3.14 y quedan dentro de las dos funciones.

**Sin comprobar hasta publicar:** cuánto se atrasa un mensaje con demora, y que la cola y el horario lleguen a la función de
Python con ese nombre de grupo. Se miden en la vista previa antes de pasar a `main` (Tarea 7).

## Enfoques

| Opción | Costo | A favor | En contra |
|---|---|---|---|
| Revisar cada 15 minutos con Schedules | $0 | Lo más simple | Hasta 15 minutos tarde. Despierta la base 96 veces por día: unas 60 de las 100 horas de Neon |
| **Un mensaje en Queues con demora hasta la hora justa, y Schedules cada 6 horas como red** | $0 | Cualquier horario. La base se despierta solo cuando hace falta | Está en beta. La precisión hay que medirla |
| Vercel Pro, revisar cada minuto | US$ 20 por mes | Simple y preciso | Paga y mantiene despierta la base |
| Un servicio de afuera que llame cada minuto | $0 | Preciso | Otra cuenta y otra clave; también mantiene despierta la base |

Va la segunda. Si la beta fallara, se vuelve a la primera cambiando solo `server/reminders/queue.py` y el horario: el resto
no depende de quién despierta al servidor.

## Diseño

### 1. Datos que se sincronizan

Dos tablas nuevas, por el mismo camino que las otras cinco (`outbox`, `rev`, gana lo más nuevo):

- `reminders`: `name` (1 a 80 caracteres), `timeOfDay` (`"HH:MM"`), `days` (1 = lunes … 7 = domingo, al menos uno, sin
  repetir), `isActive`.
- `reminderLogs`: `reminderId`, `name` (el que tenía al marcarlo), `day` (`"AAAA-MM-DD"`, el día al que corresponde),
  `takenAt`. El `id` es `<reminderId>:<day>`: marcarlo en dos dispositivos da un solo registro. Deshacer lo borra.

Borrar un aviso no borra lo tomado. El servidor valida las mismas formas que la app.

**Versión 4 de la base local.** Suma las dos tablas y pone `syncCursor` en 0. Hace falta: una app vieja ignora las filas de
tablas que no conoce pero igual avanza el cursor, y al actualizarse no las volvería a pedir. `annotateExisting` (el paso de
la 1 a la 2) pasa a usar la lista fija de las cinco tablas originales: en ese momento las nuevas no existen.

**Respaldo.** Las dos listas son opcionales en el archivo (sigue siendo versión 1). Si faltan, porque el respaldo es viejo,
restaurar no toca los avisos ni lo tomado.

**Se sube enseguida.** Cualquier cambio en estas dos tablas, también deshacer y borrar, se sube en el momento, como al
terminar un entrenamiento, y no a los 5 segundos: crear un aviso y bloquear el teléfono es lo normal, y ahí iOS frena la app.
Si el cambio sigue sin subir (sin señal, o cerró antes), la fila del aviso dice "Sin subir todavía", y en Avisos una sola
línea lo explica: "Lo que falta subir todavía no cambia lo que suena". Vale igual para crear, pausar, borrar y marcar.

### 2. Datos del servidor (`005_reminders.sql`)

Además de las dos tablas sincronizadas:

- `push_devices`: `id`, `owner_id` (se borra con la cuenta), `endpoint` único, `p256dh`, `auth`, `timezone`,
  `origin` (desde qué dirección se registró), `session_version`, `seen_at`, `tested_at` (la última prueba),
  `gone_at` (cuándo Apple dijo que esa suscripción ya no existe).
- `reminder_sends`, un renglón por aviso, dispositivo y día: `device_id` (se borra con el dispositivo), `reminder_id`, `day`,
  `time_of_day`, `due_at`, `state` (`pending`, `sending`, `sent`, `skipped`), `queued_at` (cuándo entró a la cola; vacío si
  falló), `claimed_at`. Clave: `(device_id, reminder_id, day, time_of_day)`. **Es lo que impide repetir.**

La zona horaria es del dispositivo y no de la cuenta: suena a las 9 de donde está el teléfono. Se actualiza al abrir la app.

### 3. Planear y mandar (`server/reminders/`)

**Planear** tiene dos partes. Primero, los renglones: para cada dispositivo calcula qué avisos caen en las próximas 14 horas
y deja `reminder_sends` igual a eso: agrega los que faltan, corrige `due_at` si cambió la zona (y vacía su `queued_at`) y
saca los `pending` futuros que ya no van. Solo agrega horas futuras: crear a las 14:00 un aviso de las 13:00 no manda nada
hoy. **Se calculan en la misma transacción que guarda los avisos o el dispositivo**, con la cuenta trabada. Si el cálculo falla,
se deshace solo esa parte y los avisos se guardan igual: un error ahí no puede frenar la sincronización de los
entrenamientos; lo rehace el próximo cambio o la corrida de cada 6 horas. Después, afuera, manda a la cola un mensaje por cada hora distinta que tenga renglones sin `queued_at`, `{ owner, at
}`, con demora hasta ese momento **redondeada para arriba**, y anota `queued_at`. Si por el cambio de zona la hora quedó
atrás hace menos de 2 horas, va sin demora.

Corre cuando una sincronización cambió avisos, cuando se registra un dispositivo y cada 6 horas para todas las cuentas. Con
14 horas de alcance, puede fallar una corrida sin que se pierda nada. Si la cola falla durante una sincronización, la
sincronización termina bien igual (los envíos a la cola tienen 3 segundos en total por pedido y se cortan en la primera
falla, que queda en el registro), y **cualquier** sincronización posterior de esa cuenta vuelve a intentarlo: mira si
quedaron `pending` sin `queued_at`. Un mensaje de más no molesta: al llegar no encuentra nada para mandar.

Se planean hasta 50 avisos activos por cuenta, en orden de `id`; la app no deja activar más y lo explica. Sin
`VAPID_PRIVATE_KEY` no se planea nada, y un mensaje que llegue se da por atendido sin tocar renglones.

**Mandar** (al llegar un mensaje `{ owner, at }`): toma los `pending` de esa cuenta con `due_at` ya pasado y los marca
`sending` en una transacción, así dos mensajes a la vez no toman el mismo. De cada uno mira de nuevo que siga valiendo:

| Caso | Qué hace |
|---|---|
| Pausado, borrado, otra hora u otro día | `skipped` |
| Ya marcado como tomado ese día | `skipped` |
| Cuenta suspendida o sesión del dispositivo vencida | `skipped` |
| Pasaron más de 2 horas de su hora | `skipped` |
| Contesta 2xx | `sent` |
| 404 o 410 | Anota `gone_at` en el dispositivo, sus `pending` pasan a `skipped` y no se le planea más |
| 429, 5xx o no se pudo conectar | Vuelve a `pending` y se reintenta, hasta las 2 horas |
| Se conectó, pero la respuesta no llegó | `sent`, y queda en el registro |
| Otro 4xx | `skipped` y queda en el registro, sin el `endpoint` |

**Cuándo se da por atendido el mensaje:** solo si ya no queda ningún renglón de esa cuenta con `due_at` hasta `at` en
`pending` o `sending`. Si queda alguno, pide que se lo entreguen de nuevo (`RetryAfter`): cada minuto los primeros 10
minutos y cada 10 después, unas 21 entregas, por debajo de las 32 que la cola respeta. Si todavía no es la hora, pide la
entrega para lo que falta. Con esa única regla se
cubren los tres casos en que un aviso se podría perder: el mensaje llegó antes de la hora, Apple falló, o el servidor se cayó
en el medio. A las 2 horas todo queda `skipped`, así que no reintenta para siempre; el mensaje se guarda en la cola hasta 3
horas después de `at`.

La dirección que abre la notificación es completa y se arma con el `origin` del dispositivo. No con `VERCEL_URL`, que es la
de cada publicación: abriría otra app, sin la sesión ni los datos.

El mensaje a Apple lleva urgencia alta y vence a las 2 horas de su hora: si el teléfono estaba sin señal, llega al volver
dentro de ese rato. Un `sending` de más de 5 minutos se vuelve a tomar: es la única forma de que un aviso se repita (el
servidor se cae justo entre mandarlo y anotarlo), y es preferible a perderlo. Al revés, si el pedido salió y la respuesta no
llegó, se da por mandado: lo más probable es que Apple lo tenga, y reintentar podría hacerlo sonar una vez por minuto.

La corrida de cada 6 horas también manda lo que haya quedado sin mandar y borra los renglones de más de 7 días y los
dispositivos con `gone_at` de más de 30.

**La función.** `api/cola.py` es privada: solo la llama la cola. No puede llamarse `api/avisos.py`, porque taparía la ruta
`/api/avisos`. El suscriptor declara `consumer_group=sanitize_name("api/cola.py")`: el nombre que la librería pone sola es
otro, y con ese rechaza todos los mensajes antes de llegar a nuestro código. El disparador va sin `maxConcurrency`: con 1,
una cuenta que reintenta frenaría a las demás, y la transacción ya evita repetir. Corre como mucho 60 segundos y cada envío
tiene un tope corto: así un `sending` de 5 minutos es siempre de una corrida que ya terminó. El horario publica en la misma
cola; su mensaje se reconoce porque trae `scheduleId`.

**Rutas**, con el mismo control de acceso que las demás:

- `GET /api/avisos/clave`: la clave pública. 503 `reminders_off` si el servidor no tiene la privada.
- `PUT /api/avisos/dispositivo`: `endpoint`, claves y zona. El `origin` sale del encabezado `Origin` y tiene que ser el mismo
  sitio al que llegó el pedido. En local no coincide, así que ahí los avisos no se pueden prender: se prueban con un envío
  falso. El mismo `endpoint` con otra cuenta pasa a ser de esa cuenta.
- `DELETE /api/avisos/dispositivo`: por `endpoint`, solo si es propio.
- `POST /api/avisos/prueba`: manda una notificación ya, solo al `endpoint` que recibe y si es propio. Una cada 10 segundos.

Si el `endpoint` tiene `gone_at`, o Apple contesta 404 o 410 a la prueba, la prueba y el `PUT` contestan 410
`subscription_gone`.

El `endpoint` lo manda el navegador y el servidor después le escribe, así que solo se aceptan direcciones `https` de Apple,
Google, Mozilla y Microsoft, y no se siguen redirecciones. Tope: 50 avisos
activos y 10 dispositivos por cuenta; al registrar el 11 se borra el que hace más que no se ve.

**Claves.** Una sola variable nueva, `VAPID_PRIVATE_KEY`; la pública sale de ella. No es obligatoria: sin ella todo lo demás
anda y Avisos dice "Los avisos todavía no están disponibles". El contacto de la firma es el `origin` del dispositivo, no un
mail.

**Dependencias:** `vercel-queue`, `pywebpush` y `tzdata`.

### 4. El teléfono

**Service worker.** Lo sigue generando `vite-plugin-pwa` como hasta ahora, y se le suma `importScripts: ['avisos-sw.js']`, un
archivo chico en `public/` con dos cosas: mostrar la notificación y abrir la app al tocarla. No escucha `install`, `activate`
ni `message`, así que el cartel de actualizar (`SKIP_WAITING`, versión en espera, recarga) queda igual.

El mensaje va en formato declarativo y sin `mutable`. Desde iOS 18.4 la notificación la muestra y la abre el sistema, sin
pasar por este archivo: si la app estaba abierta puede recargarse. Lo anotado en un entrenamiento ya está guardado; un texto
a medio escribir se puede perder. En los iOS anteriores lo hace este archivo: con la app abierta le manda un mensaje y ella
navega sin recargar; si no, abre la dirección. Si algún iOS abre la app en Hoy en lugar del aviso, igual está ahí para
marcarlo.

**Prender.** El permiso se pide directo desde el toque en el interruptor. La clave pública se trae antes, al abrir Avisos:
esperar a la red en medio del toque puede hacer que iOS rechace el pedido. También se consulta al abrir la app si hay avisos
activos; mientras no se sepa, Hoy no dice nada sobre los avisos apagados.

**Dónde se anota que acá están prendidos.** En `localStorage`, por cuenta. No va en `meta`, porque restaurar un respaldo la
borraría. Salir de la cuenta la borra: al volver a entrar, o si entra otra persona, los avisos empiezan apagados en ese
teléfono. Si hay avisos activos y acá están apagados, Hoy lo dice debajo del título, con el enlace a Avisos.
Se puede cerrar y no vuelve en ese dispositivo (hasta salir de la cuenta); no aparece si el servidor no tiene la clave. Si
acá estaban prendidos y dejaron de llegar (iOS cortó la suscripción o se bloqueó el permiso), Hoy también lo dice, con el
enlace a Avisos; cerrar ese cartel los deja apagados en este teléfono.

**Mantenerlo vivo.** iOS no avisa si la suscripción cambia. Por eso, al abrir la app o volver a ella, si acá estaban
prendidos se mira la suscripción:

| Qué hay | Qué hace |
|---|---|
| Suscripción y permiso | La manda al servidor, como mucho una vez por hora desde el último envío que salió bien. Cambiar la suscripción, la zona o la contraseña, o volver a ponerla, anula ese tope hasta que uno salga bien |
| Permiso, sin suscripción o con otra clave pública | Se suscribe de nuevo; si iOS no deja, muestra "Este teléfono dejó de recibir avisos" con un botón |
| Permiso denegado | Muestra cómo volver a darlo en Ajustes |
| Permiso sin contestar (iOS lo reinició) | "Este teléfono dejó de recibir avisos" con el botón, que lo vuelve a pedir |
| El servidor contesta `subscription_gone` | Da de baja la suscripción y se suscribe de nuevo; si iOS no deja, "Este teléfono dejó de recibir avisos" con el botón |
| El servidor contesta 401 (el acceso venció), acá o al sincronizar | Avisos y Hoy dicen "Este teléfono no va a sonar hasta que pongas tu contraseña", con el enlace a Cuenta |

**Apagar y salir.** Apagar da de baja la suscripción en el teléfono y en el servidor. Salir de la cuenta también. Sin señal
alcanza con la baja local: el próximo envío da 410 y el servidor deja de mandarle.

### 5. Pantallas

- **Hoy**: "Avisos de hoy", debajo del día que toca, con la hora y el botón "Tomado"; ya marcado muestra la hora y tocarlo lo
  deshace. "Ver todos" lleva a Avisos. Sin ningún aviso, una sola fila: "Avisos y suplementos". No cambia con un
  entrenamiento abierto. También está sin rutina cargada.
- **Avisos** (`/avisos`): interruptor de este teléfono, lista con un interruptor por aviso, Agregar aviso, Historial y, con
  los avisos prendidos, "Mandar uno de prueba". Con `?aviso=<id>&dia=<día>` muestra solo ese aviso, grande, y
  lo demás de ese día, como en el dibujo; vale también después de medianoche. Si el aviso ya no existe, se ve la lista normal.
- **Agregar o cambiar** (`/avisos/nuevo`, `/avisos/:id`): nombre con ejemplos para tocar, hora, días (todos marcados al
  empezar) y Borrar con confirmación.
- **Historial** (`/avisos/historial`): por nombre, un mes por vez, los días tomados y cuántos fueron. Dos avisos con el mismo
  nombre (dos tomas por día) van juntos: el total cuenta días, y el día con más de una toma muestra cuántas. No dice "24 de
  27": si los días del aviso cambiaron, ese total sería falso.
- Estados: sin instalar, sin permiso, dejó de recibir, acceso vencido, no disponible, sin señal al prender.

**Qué día es hoy.** iOS suele retomar la app sin recargarla, así que el día se recalcula al volver a la app y a la medianoche
si quedó abierta. "Tomado" y deshacer usan el día que muestra la fila. Sin esto, a la mañana se vería tomado lo de ayer.

El menú de abajo no cambia; en `/avisos` se esconde, como en Cuenta.

## Casos

| Caso | Qué pasa |
|---|---|
| Aviso creado sin señal para dentro de un rato | Se programa al sincronizar; si la hora ya pasó, hoy no suena |
| Se cambia de las 9 a las 22 después de que sonó | Suena también a las 22, salvo que ya esté tomado hoy |
| Se marca a las 8:50 el de las 9 | No suena, si alcanzó a sincronizarse |
| Dos teléfonos con la misma cuenta | Suena en los dos |
| Se sale y entra otra persona en el mismo teléfono | Empieza con los avisos apagados; al prenderlos, el teléfono queda para esa cuenta |
| La contraseña se cambió en otro aparato | Este teléfono no suena hasta volver a ponerla, y la app lo dice |
| Cambio de hora oficial | La hora que no existe suena corrida lo que saltó el reloj (2:30 pasa a 3:30); la repetida, una vez |
| Se publica una versión con mensajes en espera | Los atiende la versión que los mandó, con los datos actuales |
| Modo silencio o concentración | Manda el iPhone: es una notificación común |

## Plan

Prueba primero y un commit por tarea. Antes de empezar, traer `main`; si `cartel-actualizar` ya entró, partir de ahí.

**Orden de merge previsto:** cartel y dibujos, RM (base local 3), avisos (4), comida (5). Si avisos sale antes que RM, se
renumera antes del PR (la 3 y la migración 004 todavía no están en `main`: son de RM): un teléfono que ya pasó a la 4 no
corre después una versión 3 agregada. Las migraciones del servidor no tienen ese problema (se aplican por nombre), pero
también se ajustan. RM y comida suman pestañas al menú; avisos, ninguna.

**Tarea 1. Tablas en el servidor.** `005_reminders.sql`, modelos y `TABLES`, `fixtures/validacion.json`. Pruebas: ida y
vuelta, formas inválidas (hora 24:00, día 8, repetidos, lista vacía), marcar dos veces, borrar.

**Tarea 2. Planear y mandar.** `server/reminders/`: `occurrences.py` (cálculo puro), `service.py`, y `queue.py` y `push.py`
como puertas que las pruebas reemplazan. Pruebas: cada fila de las tablas de arriba; zonas y cambio de hora; dos envíos a la
vez; repetir el plan no duplica; la cola caída, o que tarda, no rompe ni frena la sincronización y la siguiente lo repone; el
mensaje llega 1 segundo antes; el servidor se cae entre tomar y mandar; la respuesta de Apple no llega; sin clave no se toca
nada.

**Tarea 3. Rutas, función y configuración.** Rutas, `api/cola.py`, `vercel.json`, dependencias, `.env.example`. El token de
la cola viene en los encabezados del pedido: hay que pasárselo a la librería en las rutas comunes. Pruebas: direcciones no
permitidas, dispositivo ajeno, dispositivo 11, sin clave, que `vercel.json` tenga la cola y el horario, y un pedido a
`api/cola.py` con los encabezados de Vercel y el grupo `api_Scola_Dpy`, que tiene que llegar a nuestro código.

**Tarea 4. Datos en la app.** Tipos, versión 4, sincronización, respaldo, repositorio y hooks. Pruebas: pasar de la 1, la 2 y
la 3 a la 4; el cursor en 0; un aviso cambiado o borrado y un "tomado" deshecho se suben sin esperar; respaldo viejo y nuevo;
los casos al azar que ya existen, con las tablas nuevas.

**Tarea 5. Teléfono.** `src/lib/push.ts`, `public/avisos-sw.js`, `importScripts`, prender, mantener, apagar y salir. Pruebas
con un `PushManager` falso: cada fila de la tabla; y que el `sw.js` armado siga teniendo `SKIP_WAITING`.

**Tarea 6. Pantallas.** Hoy, Avisos, agregar o cambiar, historial. Pruebas de cada estado, y del cambio de día: con otra
fecha, volver a la app cambia la lista.

**Tarea 7. Cierre.** Recorrido en el navegador (`e2e/avisos.spec.ts`, puertos 4320 y 8320): crear, marcar, deshacer, pausar,
borrar, historial y dos dispositivos. Capturas a 390 y 320 px contra los dibujos. Revisión del cambio entero por un agente
nuevo. Con el OK de Fran, subir la rama y medir en la vista previa. Antes hay que migrar la base que usa la vista previa (sin
las tablas nuevas su sincronización falla entera) y cargarle su propia `VAPID_PRIVATE_KEY`; primero se comprueba en Vercel
qué base es. Si es la de producción, no se sigue: tomaría avisos reales y los firmaría con otra clave; antes hay que darle
una propia. Se mide: diez mensajes con demora de minutos y uno de 8 horas con otra publicación en el medio (se acepta hasta 1
minuto de atraso), el horario corrido a mano, y que `api/cola` no conteste desde afuera. Si nada llega, lo primero a mirar
son los dos datos que la librería espera de Vercel: `VERCEL_DEPLOYMENT_ID` y el token OIDC del proyecto.

**Para publicar, en orden:** Fran carga `VAPID_PRIVATE_KEY` en Vercel; corre la migración; se mergea.

**Volver atrás:** no se vuelve a la versión anterior con el botón de Vercel: esa no conoce las tablas nuevas, y con un aviso
sin subir dejaría de sincronizar todo, también los entrenamientos. Se publica una que saca las pantallas, el horario y el
plan, y conserva la base local 4 y las dos tablas. Los mensajes en espera los atiende la publicación que los mandó, así que
para que dejen de sonar hay que pasar los `pending` a `skipped` en la base.

**Comprobar en el iPhone:** abrir la app instalada, entrar a Avisos, prender, mandar uno de prueba, crear un aviso para
dentro de 5 minutos, cerrar la app del todo y bloquear el teléfono. Tiene que llegar a la hora; al tocarlo se abre ese aviso,
se marca y aparece en el historial. Después, dos más: tocar un aviso con la app abierta en un entrenamiento, y apagar los
avisos sin señal (al volver la señal no tiene que llegar ninguno). En todos, mirar que llegue una sola notificación.

## Fuentes

[1] vercel.com/docs/schedules y /limits · [2] vercel.com/docs/cron-jobs/usage-and-pricing · [3]
vercel.com/docs/queues/pricing · [4] vercel.com/docs/queues/concepts · [5] vercel.com/docs/deployment-retention · [6]
webkit.org/blog/13878 · [7] webkit.org/blog/16535 · [8] developer.apple.com, "Sending web push notifications in web apps and
browsers" · [9] github.com/mdn/browser-compat-data, `Notification.json` y `ServiceWorkerGlobalScope.json` · [10]
bugs.webkit.org 319860 · [11] neon.com/docs/introduction/plans. Leídas el 28/12/2026. El precio de Vercel Pro no se volvió a
comprobar.

## Revisión

Ronda 1, 28/12/2026: 0 graves, 2 altos, 7 medios, 4 bajos. Se aceptaron todos.

Ronda 2: 0 graves, 2 altos (el nombre de grupo de la cola; "hoy" no cambiaba al retomar la app), 3 medios, 1 bajo. Se
aceptaron todos. Comprobado en el código de la librería y en lo que arma `vercel build`; falta verlo con un mensaje real.

Ronda 3: 0 graves, 1 alto (un aviso creado justo antes de cerrar la app no llegaba al servidor), 2 medios, 5 bajos. Se
aceptaron todos.

Ronda 4: 0 graves, 1 alto (el texto "puede no sonar", agregado en la ronda 3, era falso al pausar o marcar), 2 medios, 4
bajos. Se aceptaron todos; el de la suscripción vencida, con una columna en lugar de una tabla aparte.

Ronda 5: sin graves ni altos; 1 medio (faltaba cómo volver atrás) y 6 bajos. Se aceptaron todos. Corte normal.

Revisión del código terminado, 29/12/2026, por un agente que no lo había visto: sin graves ni altos; 2 medios (Hoy callaba si
el teléfono dejaba de recibir; apagar y prender enseguida podía dejarlo prendido sin suscripción) y 3 bajos. Se corrigieron
los cinco.

En las cinco rondas no se rechazó ningún hallazgo. Queda sin verificar, porque hace falta publicar o un iPhone: la precisión
de la demora, que la cola y el horario lleguen a la función, y todo lo que hace iOS al recibir y tocar el aviso.
