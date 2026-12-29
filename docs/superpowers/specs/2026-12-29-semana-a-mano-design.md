# La semana de la rutina, a mano — diseño

Fecha: 29/12/2026 · Estado: revisado en 4 rondas
Se apoya en: RM y progresiones (28/12), de donde salen los porcentajes por semana. Reemplaza en el diseño v1 (15/10) la regla "Semana del plan" y, para las rutinas que usan semanas, "Día sugerido".

## Qué se quiere

No todas las semanas se entrena todos los días. La semana la decide la persona: la elige con − y +, no avanza sola y, al completar todos los días, la app pregunta si pasa a la siguiente. De ella dependen los kilos de "Sem 1-2: 70% · Sem 3-4: 75%".

## Idea

Cada entrenamiento guarda la semana con la que se hizo. Los días hechos de una semana son los entrenamientos que la llevan escrita: cambiar la semana con − y +, corregirla o volver atrás no toca lo ya hecho.

## Reglas

**Usa semanas** (`routineWeek`). La rutina tiene duración, o alguna carga por semanas trae un porcentaje. La última es la mayor entre la duración y la que nombren esas cargas; la mostrada, la elegida, entre 1 y la última. "Sem 1-2: 60 kg · Sem 3-4: 65 kg", sin ningún porcentaje, es texto y no cuenta.

**Datos.** Tres campos opcionales; ninguno se indexa, así que no hace falta versión nueva de la base local:
- `currentWeek` en la rutina: la semana elegida. Importar una rutina que usa semanas pone la 1.
- `week` en la sesión: la semana mostrada al terminarla, la cierre quien la cierre: Cierre, la pantalla de entrar o la sincronización cuando quedaron dos abiertas. Si la rutina no usa semanas, no se escribe.
- `weekCutAt` en la rutina: las sesiones terminadas hasta ese momento no cuentan para ninguna semana. Hace falta para repetir una semana o el ciclo entero.

Activar otra rutina y volver no toca ninguno.

**Días hechos esta semana.** Los que tienen una sesión de esa rutina terminada, con la semana mostrada y posterior al corte. **Semana completa:** están hechos todos los días con ejercicios (y hay al menos uno).

**Rutina.** Control "Semana" con −, "N de M" y +, entre 1 y la última, también con una sesión abierta. Solo cambia el número. En la última, si hay más de una, aparece además "Volver a la semana 1", que pide confirmar ("Los días hechos dejan de contar.") y pone la 1 y el corte en ahora. En Día, Descanso y Cierre vale la semana de la rutina de la sesión, aunque cambie a mitad del entrenamiento: las series sin hacer cambian de kilos y las hechas no.

**Hoy, sin sesión abierta,** una sola tarjeta arriba del día destacado:
- **Semana sin elegir** y con sesiones hechas: "¿Qué semana de la rutina te toca?", con − N + desde la propuesta y "Listo". − o + en Rutina también la contesta, partiendo de la propuesta.
- **Semana completa:** "Completaste los 4 días de la semana 2.", con "Pasar a la semana 3" (solo cambia el número) o "Seguir en la 2" (misma semana, corte en el final de la sesión que la completó). En la última, "Volver a la semana 1" (la 1, corte en ahora, para que nada de este ciclo cuente en el siguiente) y "Seguir en la 5"; si la rutina es de una sola semana, un solo botón, "Empezar otra vez", que hace lo mismo que "Seguir".

**Semana sin elegir.** Le falta a las rutinas guardadas antes de este cambio, a los respaldos viejos y a una rutina que recién empieza a usar semanas. Hasta que se conteste vale la propuesta, la misma en todas las pantallas: si la rutina tiene duración, la semana por fecha desde la activación, que es la que la app venía mostrando; si no, la 1. Si la rutina no tiene ninguna sesión hecha, la propuesta es la 1, no se pregunta y "Empezar" la guarda. Con una sola semana tampoco se pregunta: vale la 1.

**Día sugerido.** En una rutina que usa semanas y que ya la tiene elegida: el siguiente al último hecho esta semana, entre los que faltan, volviendo al primero después del último; si no hay ninguno hecho, el primero; si no falta ninguno (semana completa sin contestar), el siguiente al último hecho. Se saltean los días sin ejercicios. En los demás casos, y si la última sesión de la rutina no tiene semana guardada (recién se actualizó), la regla de v1.

## Límites conocidos

- Las sesiones de antes de este cambio, y las que termine un dispositivo con la versión vieja abierta, no tienen semana y no cuentan. La primera semana después de actualizar, la pregunta llega más tarde o se pasa con +. La versión vieja además sigue mostrando la semana por fecha.
- Entrenar sin haber pasado de semana cuenta para la semana que se veía: es con esos kilos. Si se toca + antes de cerrar el entrenamiento, cuenta para la nueva.
- Volver con − a una semana ya completa muestra la tarjeta: "Seguir" la empieza de nuevo.
- Bajar a la 1 con −, en vez de "Volver a la semana 1", conserva los días hechos de esas semanas.
- La fila de la rutina se sincroniza entera y gana el cambio más nuevo: si un dispositivo atrasado cambia la duración, activa otra rutina o contesta una tarjeta vieja, la semana vuelve a la que él tenía. Se corrige con − y +. Si ya se había repetido una semana o el ciclo, también vuelve el corte anterior y los días de antes cuentan otra vez.
- Si a una rutina activa hace meses se le agrega duración recién ahora, la semana por fecha propuesta puede ser la última. La tarjeta lo corrige.
- El corte y el final de las sesiones usan la hora de cada dispositivo.

## Descartado

- **Contar por fecha** desde la activación (como era): una semana sin entrenar adelanta los porcentajes.
- **De lunes a domingo:** lo mismo, y parte en dos una semana que arranca a mitad.
- **Guardar cuándo empezó cada semana**, o deducirla de los días repetidos: cada toque de − o + cambia qué días cuentan, y corregirlo pide reglas aparte.
- **Contar las sesiones viejas de la semana en curso al actualizar:** una regla más para una sola vez.
- **Preguntar de qué semana es la sesión abierta al tocar +:** un paso más en cada cambio por un caso raro.
- **Sincronizar la semana aparte del resto de la rutina:** otra tabla para un retroceso que se arregla con un toque.

## Pruebas

Además de las de cada capa: rutina de meses que recién suma cargas por semana; actualizar a mitad de semana; saltear un día, tocar + y arrancar por ese día; + y − equivocados, seguidos y con un entrenamiento en el medio, sin perder días; contestar tarde, con sesiones en el medio; repetir la semana y repetir el ciclo, también con la última incompleta; cambiar de rutina y volver; vaciar un día; las tres formas de cerrar una sesión; un entrenamiento que llega tarde de otro dispositivo; los campos en las corridas al azar de sincronización.

## Publicar

Primero la migración `007_routine_week.sql` en Neon (`current_week` y `week_cut_at` en `routines`, `week` en `sessions`), que no afecta a la versión publicada; después la app. Al revés, un dispositivo con cambios pendientes en esas tablas no sincroniza nada hasta que se migre. La 007 de esta rama todavía no se aplicó en ninguna base de Neon, así que se reescribe; las bases de prueba se crean de cero. El 005 y el 006 están reservados por otras ramas: `server.migrate` aplica lo que falte, en el orden que sea.
