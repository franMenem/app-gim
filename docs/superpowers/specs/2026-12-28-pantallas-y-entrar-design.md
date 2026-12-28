# Pantallas nuevas y usuario en toda la app — Diseño

- **Fecha:** 28/12/2026
- **Estado:** diseño visual y pedido de usuario aprobados por Fran el 28/12/2026; reglas revisadas en 2 rondas (corte normal)
- **Se apoya en:** `2026-12-28-cuentas-design.md` (cuentas, traspaso, salida pendiente). No cambia el servidor ni las bases
- **Reemplaza de ese diseño:** "Usar la app sin cuenta" (sección 2), la ubicación de Cuenta dentro de Mis rutinas (sección 7) y restaurar el respaldo antes de entrar (sección 10), que ya se hizo: el historial de Fran está en su cuenta

## 1. Qué se busca

Mis rutinas junta la rutina activa, las anteriores, importar, el formato del CSV, la cuenta y el respaldo en una sola pantalla larga. Se reparte en cuatro pantallas y la app pasa a pedir usuario siempre.

**Éxito:**
1. Cada pantalla hace una sola cosa y se parece a su dibujo, sin perder ninguna función actual.
2. Sin cuenta en el dispositivo solo se ve Entrar (o la página de un link).
3. Quien ya entró no nota el cambio: no se le pide nada, entrena sin señal y abre en frío sin señal.
4. Ningún dato del dispositivo se borra ni queda sin salida, tampoco los cargados sin cuenta.

**Sería un fracaso aunque funcione:** que al llegar esta versión alguien que ya estaba adentro vea Entrar, aunque sea por un instante, o que alguien quede trabado sin poder entrar.

## 2. Quién ve qué

La cuenta activa se lee de `localStorage` al cargar la página, antes de dibujar (`dbAccount`). Es un dato inmediato: no hay un estado "cargando" en el que mostrar Entrar por error. No se consulta al servidor ni a IndexedDB para decidir.

| Hay cuenta activa | Ruta | Se ve |
|---|---|---|
| No | `/cuenta/link` | La página del link, igual que hoy |
| No | Cualquier otra | Entrar. La dirección pasa a `/`, así al entrar se llega a Hoy |
| Sí | Cualquiera | La app, sin mirar si el acceso venció, si hay señal o si el servidor responde |

- Entrar y salir siguen recargando la página, como hoy. Al volver a cargar se decide de nuevo.
- El dispositivo de quien ya entró tiene `cuentaActiva` guardada con el formato actual, que no cambia. Por eso la actualización no pide la contraseña.
- La barra de abajo no aparece en Entrar, Agregar rutina ni Cuenta, ni en la página del link si no hay cuenta. En la página del link con una cuenta activa sigue como hoy: ocultarla en `/cuenta` no la oculta en `/cuenta/link`.
- Sin cuenta, la página del link muestra siempre, en todos sus estados, un enlace a Entrar: ya no hay barra para salir de ahí.
- La app aplica la versión nueva al abrir Hoy, si no hay un entrenamiento abierto. Entrar hace lo mismo con la misma regla: si no, quien está afuera se quedaría con la vieja. (El navegador también puede activarla solo al cerrar y reabrir la app, aun con un entrenamiento abierto. A quien ya entró no le cambia nada; a quien no, le toca la sección 4.)

## 3. Pantallas

Los colores y las fuentes son los de la app. Ancho máximo 480 px, controles de 44 px o más y campos de 16 px o más, como hoy.

### Entrar
Según el dibujo: ícono, "Gimnasio", Usuario, Contraseña, "Entrar", "¿Olvidaste la contraseña?" (muestra "Pedile un link a quien te invitó.") y al pie "Para crear una cuenta necesitás un link de invitación."

Entre el título y el formulario puede haber avisos, en este orden:

1. **Entrenamiento sin cuenta abierto** (sección 4).
2. **Datos sin cuenta,** si el espacio sin cuenta tiene rutinas, sesiones o series: "En este teléfono hay datos cargados sin cuenta. Si son tuyos, los vas a poder sumar al entrar." y un botón "Bajar un respaldo". El botón está porque quien no tenga una cuenta ya no puede ver esos datos desde la app, y hoy sí los puede respaldar.
3. **Instalar la app,** solo si no hay datos sin cuenta (sección 5).

La pregunta "¿Son tuyas?" ocupa el lugar del formulario y de los avisos 2 y 3, con los textos y respuestas actuales. Se suma un tercer botón, "Cancelar", que vuelve enseguida al formulario sin cambiar nada (la salida del servidor se manda por detrás): hoy se cancela yéndose a otra pantalla, y ya no hay a dónde ir. Abrir la página de un link también la cancela.

Mientras se lee el espacio sin cuenta, o si no se puede leer, se ve el formulario habilitado y ningún aviso. Entrar comprueba por su cuenta que no haya un entrenamiento abierto y, si no puede leer, da el error actual ("No se pudo entrar. Probá de nuevo.").

### Mis rutinas (`/rutinas`)
- Título y círculo con la inicial del usuario en mayúscula, que abre Cuenta.
- **Avisos que piden hacer algo.** Hoy se ven acá porque Cuenta está en la misma pantalla. Si el acceso venció, hay una versión nueva o el servidor rechazó cambios, se muestra el texto actual con un enlace a Cuenta. "Sin conexión" y "cambios sin subir" se ven solo en Cuenta: se resuelven solos y Hoy ya avisa si pasa más de un día.
- **Rutina en uso:** chip "En uso", nombre, "6 semanas · 102 ejercicios" (sin duración: solo los ejercicios), los días y "Ver y editar", que va a `/rutina`. El botón de más opciones abre dentro de la tarjeta la duración, "Exportar CSV" y la fecha en que se importó.
- **Días:** el dibujo dice Gym/Kine, pero la app no guarda ese dato. Se muestra solo el día. Si el nombre es un día de la semana, van sus dos primeras letras ("Lu"); si no ("Día 1", "Torso"), el nombre entero, y la fila se parte en más de un renglón si no entra. Un lector de pantalla siempre recibe el nombre entero.
- **Guardadas:** nombre, cantidad de días, "Todavía sin usar" o "Usada hasta el … · n sesiones" y "Usar".
- **Agregar rutina** al final.
- Con un entrenamiento abierto, "Usar" queda bloqueado con el aviso actual.

### Agregar rutina (`/rutinas/agregar`)
- Volver a Mis rutinas.
- Elegir archivo. La vista previa, los errores y las advertencias actuales aparecen debajo.
- Al guardar: "Rutina guardada. Ya está en uso." y un enlace "Ver mis rutinas". Se queda en la pantalla para poder cargar varias seguidas.
- "Bajar un ejemplo" y "Cómo se arma el archivo", que se despliega con las 13 columnas (obligatoria u opcional y su explicación).
- Con un entrenamiento abierto, elegir archivo y guardar quedan bloqueados con el aviso actual.
- La pantalla vacía de Hoy y de Rutina lleva acá.

### Cuenta (`/cuenta`)
- Volver a Mis rutinas, inicial, usuario y el chip "Guardado" o los estados actuales.
- "Sincronizar ahora", "Personas" (solo la cuenta dueña) y "Cambiar contraseña". Los dos últimos se despliegan debajo de su fila.
- **Respaldo:** "Hacer respaldo" con la fecha del último y "Restaurar respaldo" con la confirmación actual. La copia de antes de sumar los datos, si hay, se baja desde acá.
- **Salir**, con la confirmación y los avisos actuales. Como ahora afuera no se puede usar nada, la confirmación suma "Para volver a usar la app vas a tener que entrar, y para eso hace falta señal." y, con el acceso vencido, "Si tu cuenta está suspendida, no vas a poder volver a entrar."
- **Acceso vencido:** el aviso y el campo de contraseña actuales ocupan el lugar de la primera lista. Respaldo y Salir siguen.
- **Cuenta creada de nuevo:** la pregunta actual ocupa el lugar de la primera lista y de Salir.
- Con un entrenamiento abierto, Salir y Restaurar quedan bloqueados, con un solo aviso y el enlace para volver a la sesión.

Donde la app hoy manda a Mis rutinas por algo de la cuenta (cambios sin subir hace más de un día, la página del link), pasa a mandar a Cuenta o a Entrar, y los textos dejan de decir "en Mis rutinas".

### Después de entrar por primera vez en un dispositivo
Ahora se llega a Hoy, que con la base local vacía dice "Todavía no tenés una rutina" mientras el historial todavía está bajando. Esto cambia **solo lo que hoy es la pantalla vacía** de Hoy, Rutina y Mis rutinas; si en la base local hay algo para mostrar (una rutina, un entrenamiento abierto), se muestra como siempre. Donde iría la pantalla vacía, y mientras esa base nunca haya terminado de sincronizar:

- Hasta el primer fallo, y mientras esté corriendo o hayan pasado menos de 10 segundos desde que cargó la página: "Trayendo tus datos…".
- Después de un fallo, aunque se esté reintentando, o si nada corre pasados los 10 segundos: la pantalla vacía de siempre, con sus acciones, más "Todavía no pudimos traer los datos de tu cuenta." y un enlace a Cuenta.

En Mis rutinas esto reemplaza solo la línea "Todavía no tenés rutinas."; el título, el círculo y Agregar rutina siguen siempre.

## 4. Un entrenamiento sin cuenta abierto

No se puede entrar con uno abierto (el traspaso no lo admite) y la pantalla del día ya no se ve. Entrar muestra qué quedó abierto: el día, si se conoce, y cuántas series tiene.

| Series | Opciones |
|---|---|
| Ninguna | "Descartarlo" |
| Alguna | "Terminarlo y guardarlo" y "Descartarlo", que pide confirmación porque borra esas series |

- Terminar es lo mismo que "Terminar sin responder": conserva las series y la hora de la última si quedó olvidado. Después se suma a la cuenta como el resto.
- Descartar uno con series hoy obliga a sacarlas una por una. Acá se borran junto con la sesión, en una sola operación.
- Las dos acciones limpian el descanso en curso, como hoy, y sirven aunque la rutina o el día ya no existan.
- Mientras haya uno abierto no se ofrece bajar un respaldo (podría no poder restaurarse).
- Mientras haya uno abierto el botón Entrar está bloqueado y el aviso dice por qué. Se puede escribir usuario y contraseña igual.
- Si aparece uno con la pregunta "¿Son tuyas?" en pantalla (desde otra pestaña con la versión anterior), el aviso se muestra arriba de la pregunta, que sigue abierta.

## 5. Instalar en el iPhone

La app instalada guarda sus datos aparte de Safari. Por eso conviene instalar antes de entrar, salvo que en Safari ya haya datos sin cuenta: esos solo se pueden sumar entrando ahí.

| Dónde (Safari de iPhone, sin instalar) | Texto |
|---|---|
| Entrar, sin datos sin cuenta | "Antes de entrar, instalá la app: Compartir → Agregar a inicio. Después abrila desde ahí y entrá." |
| Entrar, con datos sin cuenta | Va en el aviso de esos datos y no se puede cerrar: "Entrá acá para sumarlos a tu cuenta y después instalá la app. Si pasás varios días sin usar esta página, Safari puede borrarlos: bajá un respaldo." |
| Link, cuenta creada, sin datos sin cuenta | El texto actual, sin "en Mis rutinas" |
| Link, cuenta creada, con datos sin cuenta | "Entrá primero acá, para sumar a tu cuenta lo que ya cargaste en Safari. Después instalá la app: Compartir → Agregar a inicio." |
| Hoy, ya adentro | "Instalá la app: Compartir → Agregar a inicio. La primera vez te va a pedir que entres de nuevo; tu historial aparece solo." |

Las dos filas del link valen solo sin una cuenta activa. Con otra cuenta activa va el texto actual y "primero salí de …", como hoy.

Los avisos de instalar de Entrar y de Hoy se pueden cerrar y se recuerda, como hoy, con la misma marca. Ninguno impide entrar en Safari.

El texto actual de Hoy ("Lo que guardes acá en Safari no pasa a la app instalada") deja de ser cierto con cuenta.

## 6. Errores y casos

| Situación | Qué pasa |
|---|---|
| Abrir en frío sin señal, ya adentro | La app completa, desde el service worker |
| Entrar sin señal | "Sin conexión. Entrá cuando tengas señal." |
| Acceso vencido, cuenta suspendida o servidor caído | Se entrena igual. Se avisa en Cuenta y, si hay que hacer algo, en Mis rutinas |
| Otra pestaña entra o sale | Esta se recarga sola y muestra lo que corresponde |
| Se contesta "No, dejarlas aparte" | Los datos quedan en el espacio sin cuenta. Al salir, Entrar los vuelve a mencionar y se vuelve a preguntar |
| El navegador perdió `localStorage` pero no las bases | Entrar. Al entrar con la misma cuenta se retoma su base local, con lo que no había subido |

## 7. Pruebas

- **Componentes:** cada regla de las secciones 2 a 5, incluida la app con una `cuentaActiva` escrita por la versión anterior: el primer dibujo ya es la app y nunca aparece Entrar.
- **Las pruebas actuales** que usan la app sin cuenta pasan a usarla con cuenta y comprueban lo mismo.
- **Navegador, con el servidor de verdad:** entrar, cortar la señal, abrir en frío y entrenar; acceso vencido; sumar los datos y perder la señal antes de sincronizar; dos personas en un dispositivo; datos sin cuenta y su pregunta; entrenamiento sin cuenta abierto; salir vuelve a Entrar.
- **Actualización, a mano una vez:** el mismo navegador entra con la versión publicada (`ef214e2`), se le cambia el build por el nuevo y tiene que seguir adentro con sus datos.
- **A la vista:** capturas a 390×844 contra los dibujos, a 320 px y con nombres largos.

## 8. Decisiones tomadas y límites conocidos

- **El usuario se pide en la app, no protege los datos del dispositivo.** Como dice el diseño de cuentas, alguien con conocimientos y el teléfono desbloqueado puede leer las bases locales.
- **No se sigue un entrenamiento sin cuenta desde donde quedó:** se termina o se descarta. Permitirlo obligaría a abrir la pantalla del día, el descanso y el cierre sin cuenta. Solo le pasa a quien usaba la app sin cuenta y recibe esta versión en medio de un entrenamiento.
- **Si `localStorage` no se puede usar** (cookies bloqueadas) no se puede entrar y, por lo tanto, no se puede usar la app. Antes se podía usar sin cuenta.
- **Restaurar un respaldo sin cuenta ya no se puede.** Se restaura adentro, y ahí reemplaza todo en vez de sumar, como hoy. Lo cargado sin cuenta se suma solo entrando en ese mismo dispositivo.
- **Safari puede borrar los datos de una página que no se abre por varios días.** Pasa hoy igual; ahora es más probable para quien usaba la app en Safari sin cuenta y todavía no consigue una. Por eso el aviso y el respaldo. La app instalada no tiene ese límite.
- **Un traspaso cortado retiene esos datos para esa cuenta,** como dice el diseño de cuentas. Ya no se ven en la app, pero Entrar los menciona y deja respaldarlos.
- **"Compartir → Agregar a inicio"** puede estar un toque más adentro según la versión de iOS. Se mantiene el texto actual; Fran lo mira en el iPhone.
- **Desplegar en vez de abrir otra pantalla** para Personas, Cambiar contraseña y las 13 columnas: conserva el comportamiento ya probado (el link secreto se va al cerrar) y no suma rutas.
- **Hoy no cambia** salvo sus enlaces, el aviso de instalar y "Trayendo tus datos…". Sigue diciendo "Rutina activa".

- **Salir sin señal deja sin app hasta tener señal.** Se avisa antes de confirmar. Bloquearlo sería peor en un teléfono compartido.

## 9. README

Deja de decir que se puede usar sin cuenta, explica las pantallas nuevas y dónde se importa la rutina de demostración, y suma capturas nuevas con esa rutina.

## 10. A criterio de quien construye

Nombres de componentes y archivos, espaciados cuando un aviso no está en el dibujo, y el detalle de cada animación o foco dentro del estilo actual.
