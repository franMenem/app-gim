# La semana de la rutina, a mano — diseño

Fecha: 29/12/2026 · Estado: aprobado
Se apoya en: RM y progresiones (28/12), de donde salen los porcentajes por semana.

## Qué se quiere

No todas las semanas se entrena todos los días. La semana la decide la persona: la elige con − y +, nunca cambia sola y, al completar todos los días, la app pregunta si pasa a la siguiente. De ella dependen los kilos de "Sem 1-2: 70% · Sem 3-4: 75%".

## Reglas

**Datos.** La rutina suma `currentWeek` y `weekStartedAt`, opcionales. Sin ellos es la semana 1: así siguen andando las rutinas ya guardadas, los respaldos viejos y un dispositivo sin actualizar. No hace falta versión nueva de la base local (no se indexan). Importar arranca sin los dos; volver a una rutina los conserva.

**Cuál es** (`routineWeek`). La última es la mayor entre la duración y la última que nombren las cargas por semana. Sin ninguna de las dos, la rutina no usa semanas. La mostrada es la elegida, entre 1 y la última. En Día, Descanso y Cierre vale la de la rutina de la sesión, aunque se cambie a mitad del entrenamiento.

**Semana completa** (`weekDone`). Cada día con ejercicios tiene una sesión terminada, de esa rutina, después del comienzo de la semana (`weekStartedAt`; si falta, `activatedAt`; si faltan los dos, cuentan todas).

**Rutina.** Control "Semana" con −, el número "de N" y +, también con una sesión abierta. Volver a la semana con la que se abrió la pantalla recupera su comienzo, para que un toque equivocado no haga perder la cuenta de días; si la semana cambió desde otro dispositivo, lo recordado se descarta.

**Hoy.** Con la semana completa y sin sesión abierta, una tarjeta arriba del día destacado: "Pasar a la semana N+1" o "Seguir en la N"; en la última, "Volver a la semana 1". Seguir es la misma semana con comienzo ahora. Sigue ahí hasta que se conteste.

## Descartado

- **Contar por fecha** desde la activación (como era): una semana sin entrenar adelanta los porcentajes.
- **De lunes a domingo:** lo mismo, y parte en dos una semana que arranca a mitad.
- **Guardar la semana en cada sesión:** más datos que sincronizar y no hace falta: alcanza con la de la rutina y la fecha en que empezó.

## Publicar

Primero la migración `007_routine_week.sql` en Neon, que no afecta a la versión publicada; después la app. Al revés, el servidor nuevo escribe en columnas que todavía no existen y las rutinas dejan de subir. El 005 y el 006 están reservados por otras ramas: `server.migrate` aplica lo que falte, en el orden que sea.
