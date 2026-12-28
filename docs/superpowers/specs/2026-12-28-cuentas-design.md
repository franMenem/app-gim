# Usuario y contraseña por persona — Diseño

- **Fecha:** 28/12/2026
- **Estado:** revisado en 2 rondas y aprobado por Fran el 28/12/2026
- **Issue:** FUN-1 en Orbit
- **Reemplazado en parte por:** `2026-12-28-pantallas-y-entrar-design.md`: la app ya no se usa sin cuenta, y Cuenta es una pantalla propia
- **Se apoya en:** `2026-12-26-neon-e-ia-design.md` (etapa 2, construida en la rama `neon-ia` y todavía sin publicar)
- **Reemplaza:** la parte "Acceso" de ese diseño (código personal único) y "Varios usuarios" en su lista de fuera de alcance

## 1. Qué se busca

Fran quiere usar la app y que también la pueda usar alguien más, cada uno con su historial. Se hace antes de publicar la nube porque cambia cómo se entra.

**Éxito:**
1. Dos personas usan la app, en teléfonos distintos o en el mismo, y ninguna ve ni recibe datos de la otra.
2. Una persona entra con su cuenta en dos dispositivos y ve el mismo historial en los dos.
3. El historial que Fran ya tiene pasa a su cuenta sin perder ni repetir nada.

**No se busca:** registro abierto a desconocidos, compartir rutinas entre cuentas, ni ver el entrenamiento de otra persona.

**Sería un fracaso aunque funcione:** que en el gimnasio la app pida la contraseña o no deje registrar una serie por falta de señal.

## 2. Situaciones

| Situación | Qué pasa |
|---|---|
| La misma cuenta en dos dispositivos | Mismo historial en los dos. Lo que se carga en uno aparece en el otro (ya funciona así) |
| Dos cuentas en el mismo dispositivo, una después de la otra | Cada una ve solo lo suyo. Sus datos se guardan en bases locales separadas |
| Usar la app sin cuenta | Funciona como hoy, con los datos solo en ese dispositivo |
| Sin señal, ya adentro | Todo funciona. No se pide nada |
| Entrar por primera vez o volver a entrar | Hace falta señal |

## 3. Enfoques considerados

| | A. Nuestro servidor (**elegido por Fran el 28/12/2026**) | B. Login administrado de Neon |
|---|---|---|
| Entra con | Usuario y contraseña, sin mail | Mail y contraseña |
| Contraseña olvidada | Fran genera un link | Mail automático; para uso real conviene un proveedor de correo propio |
| Seguridad | A nuestro cargo | A cargo de Neon |
| Pruebas | Todo local | Necesita Neon |

Se eligió A porque la van a usar pocas personas conocidas, no guarda mails ajenos y aprovecha el servidor en Python ya hecho. B además obligaba a pasar el login por nuestro servidor, porque Safari bloquea cookies de otro dominio. Si algún día se abre el registro a desconocidos, se revisa.

## 4. Cuentas en el servidor

### Datos (migración `003`)
- **`accounts`:** `id` (aleatorio, es el `owner_id` de las tablas que ya existen), `username`, `password_hash`, `is_owner` (una sola cuenta puede serlo), `session_version`, `disabled_at`, `created_at`.
- **`account_links`:** links de un solo uso. Guarda la huella del token, nunca el token; tipo (`owner`, `invite`, `reset`), cuenta (solo en `reset`), vencimiento y uso.
- **`login_attempts`:** intentos fallidos recientes, por usuario y por dirección de red. La dirección se guarda como huella. Lo de más de un día se borra.

Las cinco tablas de entrenamiento no cambian: ya están separadas por `owner_id`. Nunca se publicó nada, así que no hay filas de producción con el dueño fijo `"fran"`.

### Usuario y contraseña
- **Usuario:** de 3 a 30 caracteres, letras sin acento, números, punto, guion y guion bajo. No distingue mayúsculas. No se puede cambiar en esta versión.
- **Contraseña:** de 10 a 128 caracteres, sin exigir símbolos. No puede ser igual al usuario ni estar en una lista corta de contraseñas comunes. Se normaliza (NFKC) para que un acento escrito en iPhone y en Mac sea el mismo.
- **Cómo se guarda:** con `scrypt` de la biblioteca estándar de Python (N=2^15, r=8, p=3, sal propia por cuenta, con `maxmem` de 64 MiB porque el valor por defecto no alcanza), con los parámetros junto a la huella para poder subirlos después.

### Sesión
- Sigue la cookie firmada actual (`gym`, solo `/api`, invisible para JavaScript, se renueva con el uso, 400 días). Ahora lleva el `id` de la cuenta y su `session_version`.
- En cada pedido privado el servidor comprueba que la cuenta exista, no esté suspendida y tenga la misma `session_version`. Si no, responde 401.
- Cambiar la contraseña sube `session_version`: los demás dispositivos quedan afuera y el que la cambió sigue adentro. El cambio espera a que termine la sincronización en curso, para que una respuesta demorada no reponga la cookie vieja.
- **Regla central:** cada pedido privado dice también para qué cuenta es, en el encabezado `X-Account`, según la base local que está usando la página (la única excepción es la salida pendiente, ver sección 6). Si no coincide con la cookie, el servidor responde 401 y no lee, no escribe, no renueva ni borra la cookie. Así, una pestaña vieja o una respuesta demorada no pueden mezclar cuentas: lo peor que pasa es que se vuelve a pedir la contraseña.

### Límite de intentos
- La dirección de red sale del encabezado que pone Vercel (`x-forwarded-for`), no de la conexión, que sería siempre la de su proxy. En local, de la conexión.
- 10 fallos por usuario o 30 por dirección de red en 15 minutos → 429, "Demasiados intentos. Probá de nuevo en 15 minutos."
- El intento se anota antes de comprobar la contraseña, para que muchos pedidos a la vez no lo esquiven. Un pedido ya rechazado por el límite no se anota, así la espera no se alarga. Entrar bien borra ese intento y los fallos anteriores de ese usuario.
- Un usuario que no existe tarda lo mismo y da el mismo mensaje que una contraseña equivocada.
- El límite no afecta a los dispositivos que ya están adentro.
- Cambiar la contraseña desde la app usa el mismo límite para la contraseña actual.

## 5. Altas, olvidos y bajas

**Links.** Tienen la forma `/cuenta/link#<token>`. El token va después del `#`, así no llega a los registros del servidor ni a la vista previa de WhatsApp, y la app lo saca de la barra al abrirlo. Es aleatorio de 32 bytes y sirve una sola vez. La invitación dura 7 días y el de contraseña, 24 horas. Pedir otro de contraseña anula el anterior.

**Invitación.** La persona abre el link, elige usuario y contraseña, y ve "Tu cuenta está lista". Crear la cuenta **no inicia sesión**: en iPhone el link abre en Safari, y la app instalada tiene sus datos aparte. La pantalla explica cómo instalar la app y ofrece "Entrar acá" para quien usa la compu; si en ese navegador ya hay una cuenta activa, dice que primero hay que salir de ella. Si el usuario ya existe, se avisa y el link sigue sirviendo.

**Contraseña olvidada.** La pantalla de ingreso dice "¿La olvidaste? Pedile un link a quien te invitó". La persona abre el link y elige otra. Se cierran sus sesiones en todos los dispositivos y se borran sus intentos fallidos. Los datos locales no se tocan.

**Pantalla de Fran** (solo la cuenta dueña, dentro de Cuenta):

```
Personas
  fran        Dueño
  martina     [Link de contraseña]  [Suspender]
[ Invitar a alguien ]   1 invitación pendiente · Anular todas
```

- Invitar y Link de contraseña crean el link y lo muestran con dos botones, **Compartir** y **Copiar**. Son dos toques porque Safari solo abre la hoja de compartir directo desde un toque, sin esperar al servidor en el medio.
- Las invitaciones vencidas no cuentan como pendientes.
- Suspender corta el acceso a la nube y no borra nada. La cuenta se ve como "Suspendida" y su botón pasa a ser **Reactivar**. El dueño no se puede suspender a sí mismo.
- El servidor exige ser dueño en cada una de estas acciones; ocultar los botones no es la protección.
- Fran ve nombres de usuario, no entrenamientos.

**Comandos,** para lo que no se puede hacer desde la app. Muestran a qué base van y piden confirmación, como el de migraciones. Los que dan un link reciben la dirección de la app como parámetro:
- `primera-cuenta`: link para crear la cuenta dueña. Falla si ya existe.
- `recuperar <usuario>`: link de contraseña, también para el dueño.
- `borrar <usuario>`: borra la cuenta y todos sus datos del servidor, sin vuelta atrás. La copia local de sus dispositivos queda.

## 6. Datos separados en cada dispositivo

### Una base local por cuenta
- `app-gimnasio`, la que existe hoy, pasa a ser el **espacio sin cuenta**.
- Cada cuenta usa `app-gimnasio:<id de la cuenta>`.
- El dispositivo recuerda en `localStorage` qué cuenta está activa (`id`, usuario y si es dueña). La app elige la base al arrancar. No guarda contraseñas.
- Al entrar o salir se cambia la cuenta activa y **la página se recarga**. Así ninguna pantalla, consulta ni sincronización en curso sigue con la base anterior. Las demás pestañas se enteran y se recargan.
- El espacio sin cuenta nunca sincroniza. Si tiene marcas de conexión de pruebas anteriores, se le borran al arrancar; los datos no se tocan.
- No se puede entrar ni salir con una sesión de entrenamiento abierta: "Terminá o descartá el entrenamiento antes de entrar" (o "de salir"). Volver a poner la contraseña de la misma cuenta sí se puede, porque no cambia de base.

### Entrar
1. Usuario y contraseña. Solo se puede estando en el espacio sin cuenta; para cambiar de cuenta primero se sale.
2. Si el espacio sin cuenta tiene datos, se pregunta, sin opción preelegida:

```
En este teléfono hay 1 rutina y 42 sesiones sin cuenta.
¿Son tuyas?
[ Sí, sumarlas a mi cuenta ]
[ No, dejarlas aparte ]
```

3. La app se recarga en la cuenta y sincroniza.

Si se cierra la app antes de contestar, no cambió nada.

### Sumar los datos sin cuenta
Es un traspaso, no una copia: si quedaran, se los podría sumar otra persona.

1. Se comprueba de nuevo que no haya una sesión abierta y se anota en el espacio sin cuenta para qué cuenta es el traspaso y qué filas incluye. Esa anotación sobrevive a restaurar un respaldo y a la limpieza de arranque.
2. En una sola operación sobre la base de la cuenta: se guarda una copia de seguridad de lo que había en el espacio sin cuenta (una por traspaso; reemplaza a la copia `antes-de-la-nube` actual, y Cuenta ofrece bajar la última), se escriben las filas y se anotan todas para subir. Conservan identificador y fechas. Esas fechas quedan registradas como vistas, para que los cambios siguientes les ganen aunque el reloj atrase. Si una fila ya estaba, o la cuenta tiene un borrado de esa fila sin subir, gana lo más nuevo. Dos rutinas activas o dos sesiones abiertas se resuelven con las reglas de la sincronización.
3. Se activa la cuenta.
4. Se vacía el espacio sin cuenta, solo de las filas que se copiaron y no cambiaron desde entonces, y se borra la anotación del paso 1.

Si se corta en el medio no se pierde nada: con la cuenta activa, el paso 4 se completa al abrir. Sin ella, al volver a entrar con esa cuenta no se pregunta de nuevo: se repite desde el paso 2 con las filas anotadas, que no duplica. Mientras tanto esas filas no se le ofrecen a ninguna otra cuenta. Lo que se haya cargado después no entra en ese traspaso: se pregunta como siempre. La excepción es lo que cuelga de una fila anotada (un ejercicio agregado a esa rutina, por ejemplo): va con ella, porque suelto no se vería en ningún lado. Si el paso 2 falla sin cortarse, se borra la anotación y todo queda como antes de entrar.

### Salir
- Se vuelve al espacio sin cuenta. La base de la cuenta queda guardada en el dispositivo con sus cambios pendientes, sin mostrarse, y se retoma al volver a entrar.
- Con cambios sin subir se avisa cuántos son antes de confirmar.
- Sin señal también se puede salir: la salida del servidor queda anotada y se hace después. La anotación pasa a guardarse fuera de las bases, en `localStorage`, con el `id` de la cuenta que sale, y se envía con ese `id` en `X-Account` esté activa la cuenta que esté. Se borra cuando el servidor contesta 204 o 401, y también al entrar con cualquier cuenta, porque la cookie nueva reemplaza a la anterior.
- Entrar y salir van de a uno en todo el dispositivo, no por base. Por la regla del `X-Account`, una salida atrasada de una cuenta no cierra la de otra.

### Acceso vencido
Si el servidor responde 401, la cuenta sigue activa y se puede entrenar. Cuenta muestra "Poné tu contraseña para seguir sincronizando", con el usuario fijo. Para entrar con otra cuenta hay que salir.

Si el ingreso devuelve un `id` distinto al de la cuenta activa (la cuenta se borró y se volvió a crear, o la base del servidor se rehizo), se pregunta: "Tu cuenta se creó de nuevo. ¿Sumarle lo que hay en este teléfono?" Con "Sí" se hace el mismo traspaso, con la base de la cuenta vieja como origen. Con "No" no cambia nada: sigue la cuenta vieja, sin sincronizar.

## 7. En pantalla

La sección "Nube" de Mis rutinas pasa a llamarse **"Cuenta"**.

| Estado | Qué muestra |
|---|---|
| Sin cuenta | "Entrá con tu cuenta para guardar tu historial y verlo en todos tus dispositivos." Usuario, contraseña, "Entrar" y "¿La olvidaste?" |
| Adentro | Usuario, el estado de sincronización actual, "Sincronizar ahora", "Cambiar contraseña" y "Salir" |
| Acceso vencido | Usuario fijo, contraseña, "Entrar" y "Salir" |
| Suspendida | Igual que acceso vencido. Al intentar entrar con la contraseña correcta: "Esta cuenta está suspendida. Hablá con quien te invitó." |

Los campos permiten que el iPhone guarde y complete la contraseña. Los textos que hoy dicen "código" se cambian.

## 8. Errores

| Situación | Qué pasa |
|---|---|
| Usuario o contraseña incorrectos | "Usuario o contraseña incorrectos.", sin decir cuál |
| Link vencido, usado o anulado | "Este link ya no sirve. Pedí uno nuevo." |
| Sin señal al entrar | "Sin conexión. Entrá cuando tengas señal." |
| Falla el traspaso | No se activa la cuenta y los datos quedan donde estaban. Se puede reintentar |
| Se cambia `COOKIE_SECRET` | Todos vuelven a poner su contraseña. Nada local se pierde |

## 9. Pruebas

- **Servidor:** ingreso, límites (también con pedidos simultáneos), links vencidos o usados a la vez, sesión que cae al cambiar la contraseña o suspender, y permisos de la cuenta dueña. En cada ruta privada: sin cookie, con cookie de otra cuenta en `X-Account`, y con la correcta.
- **Separación:** dos cuentas con los mismos identificadores de fila no se ven ni se pisan.
- **Dispositivo:** entrar con A, cargar, salir, entrar con B y volver a A, con pendientes y sin señal en cada paso. La prueba al azar de sincronización que ya existe suma cambios de cuenta.
- **Traspaso:** cortado después de cada paso, repetido, con cambios desde otra pestaña y con datos ya presentes en la cuenta.
- **Navegador:** invitación → cuenta → ingreso → traspaso → mismo historial en otro navegador → otra cuenta en el primero sin ver nada.
- `npm run probar-nube` crea cuentas de prueba y muestra sus datos de ingreso al arrancar.

## 10. Orden de construcción

1. Cuentas, sesión, límites y comandos en el servidor.
2. Links y acciones de la cuenta dueña.
3. Una base local por cuenta, entrar, salir y traspaso.
4. Pantallas.
5. Recorrido completo en el navegador, README y `.env.example`. Desaparece `APP_ACCESS_CODE`.

Después se retoma la publicación (tareas 2 y 9 del plan de Neon), que hay que ajustar: la cuenta de Fran se crea con `primera-cuenta`, y su historial se restaura desde el respaldo **antes** de entrar, así el traspaso lo suma a su cuenta.

## 11. Decisiones tomadas y límites conocidos

- **Solo se invita a gente conocida.** Una cuenta invitada podría llenar la base o forzar que todos vuelvan a subir sus datos (no se pierde nada). No hay cuotas por cuenta.
- **Al salir, la copia local no se borra.** Desde la app nadie la ve sin la contraseña, pero alguien con conocimientos y el dispositivo desbloqueado podría leerla. Se prefiere eso a perder cambios sin subir o el resguardo que da esa copia si se pierden datos en el servidor. Si se pierde la cuenta misma, solo se recupera desde un dispositivo que siga adentro o desde un respaldo en archivo.
- **Quien sepa un usuario puede bloquearle nuevos ingresos por 15 minutos.** No afecta a los dispositivos ya conectados.
- **Un traspaso cortado justo antes de activarse retiene esos datos para esa cuenta.** Si esa persona no vuelve a entrar, siguen a la vista en el espacio sin cuenta y se pueden respaldar, pero no sumar a otra cuenta.
- **Escribir desde otra pestaña durante un traspaso** puede dejar esas filas en el espacio sin cuenta. No se pierden. Una rutina, una sesión o una serie se ofrecen en el próximo ingreso; un día o un ejercicio sueltos no disparan la pregunta por sí solos: quedan ahí y pasan cuando haya otra cosa que ofrecer y se conteste que sí.
- **Reactivar una cuenta suspendida vuelve a dar por válidas sus sesiones anteriores.** Si se perdió el teléfono, primero un link de contraseña (usarlo cierra esas sesiones) y después reactivar.
- **Salir de una cuenta que se creó de nuevo** deja la base vieja de ese dispositivo sin forma de abrirse desde la app.
- **Si la base del servidor vuelve a un punto anterior,** hay que cambiar `server_identity` a mano, como ya pide el plan de Neon. Con varias cuentas, la detección automática puede no darse cuenta.
- **La IA queda solo para la cuenta dueña** hasta que la etapa 3 sume un tope mensual por persona.
- **Sin segundo factor, sin mail y sin cambio de nombre de usuario** en esta versión.
- **Quedan para sus propios issues:** el perfil con lesiones (FUN-2) y el resto de las funciones nuevas. La pregunta de molestias del cierre sigue igual para todos hasta FUN-2.

## 12. A criterio de quien construye

Nombres de rutas y módulos, la lista de contraseñas comunes, el detalle visual dentro del estilo actual y cómo se comparte la conexión a la base entre la comprobación de acceso y la acción.
