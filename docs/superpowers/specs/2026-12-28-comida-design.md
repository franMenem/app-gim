# Comida, entrega 1 — diseño y plan

Fecha: 28/12/2026 · Estado: construido e integrado con RM y avisos; sin publicar · Ticket: FUN-5
Se apoya en: nube (26/12), cuentas (28/12), RM y progresiones (28/12).

## 1. Qué se busca

1. Anotar lo que se come y ver las calorías del día.
2. Ver cuánto falta para el objetivo y cómo viene la evolución.
3. Que las calorías salgan de una tabla de alimentos con origen conocido, no de la memoria de nadie.

**Éxito:** desde Comida, anotar un alimento que se comió en los últimos 90 días lleva tres toques (+, el alimento, Anotar) y ninguna palabra escrita. Todo anda sin señal y aparece en el otro dispositivo.

**Sería un fracaso aunque funcione:** que la app recomiende cuánto comer, rete o festeje; que un total mezcle datos inventados sin avisar; que cambiar la tabla de alimentos cambie días ya anotados.

**Queda afuera, con ticket propio:** foto y texto con IA (entrega 2), cargar la dieta (entrega 3) y código de barras. También afuera: carbohidratos y grasas en pantalla, sumar las calorías del entrenamiento, peso corporal, agua, y armar recetas propias.

## 2. Decisiones

| Tema | Decisión | De quién |
|---|---|---|
| Orden | Tres entregas; primero sin IA | Fran |
| Objetivo | Lo pone la persona. La app no lo calcula ni lo sugiere | Fran |
| Menú | Cinco pestañas: Hoy, Rutina, Comida, Progreso, Mis rutinas. La evolución de calorías vive dentro de Comida | Coordinación |
| Tabla de alimentos | Propia, dentro de la app, con nombres argentinos y valores de USDA FoodData Central (dominio público) | Diseño |
| Lo anotado es una copia | Cada anotación guarda nombre y valores del momento. Corregir la tabla o un alimento propio no cambia el pasado | Diseño |
| Comidas | Cuatro fijas: desayuno, almuerzo, merienda y cena. Lo de media mañana va donde la persona quiera | Diseño |
| Qué se cuenta | Calorías y proteínas | Diseño |

## 3. Enfoques considerados

- **Tabla propia dentro de la app (elegido).** Anda sin señal, es rápida y cada valor se puede rastrear. A cambio, hay que elegir y traducir los alimentos a mano, y lo que falta se carga desde la etiqueta.
- **Consultar USDA u Open Food Facts en cada búsqueda.** Muchos más alimentos, pero no anda sin señal, los nombres vienen en inglés o incompletos y manda afuera lo que se busca. Open Food Facts queda para el código de barras.
- **Guardar la tabla en el servidor.** Se actualizaría sin publicar la app, pero suma una descarga y un estado "sin tabla todavía" sin ninguna ventaja con unos cientos de alimentos.

## 4. Tabla de alimentos

**Archivos.** `data/alimentos.csv` es la lista elegida a mano y la única fuente. `scripts/alimentos.py` la cruza con los dos archivos de USDA y escribe `src/data/foods.json`, que viaja con la app. Los archivos de USDA no van al repo: el script recibe sus rutas y comprueba el SHA-256 de cada ZIP, sin extraer.

- SR Legacy, abril 2018, en CSV (`FoodData_Central_sr_legacy_food_csv_2018-04.zip`): `b80817294b8850530aaedf2e515c02593b1824f763a0ff356e5c2081643e6fd0`
- FNDDS, octubre 2024, en JSON (el ZIP que trae `surveyDownload.json`): `dfb06ae7ddc397ccd570b91c14b75438ab2ba39f64f22d321f61d4a52a77f3eb`

**Columnas del CSV:** `id`, `nombre`, `sinonimos`, `origen`, `fuente`, `unidad`, `gramos_unidad`, `medida` (`g` o `ml`), `nota`.

- `id` es una palabra fija (`empanada-carne`). Una vez publicado no se cambia, no se borra ni se reutiliza: las anotaciones lo nombran.
- `nombre` dice el estado cuando cambia las calorías: "Arroz blanco, cocido", "Carne picada, cocida". Si se come de una sola forma, no.
- `origen` es uno de tres:

| Origen | `fuente` | Qué ve la persona |
|---|---|---|
| `directo` | Un FDC ID, solo si la descripción de USDA nombra ese mismo alimento o corte | "Es un valor promedio: cambia según la receta y el tamaño. Si sabés el peso, usá gramos." Con `ml`, el final es "Si sabés cuánto es, usá mililitros." |
| `parecido` | El FDC ID de un equivalente (merluza con *whiting*, medialuna con *croissant*, vacío con *flank steak*) | Lo mismo, y "No hay datos de este alimento: usamos los de uno parecido." |
| `receta` | Ingredientes con gramos y peso final (`<FDC ID>:200;<FDC ID>:50=230`) | Lo mismo, y "Calculado con una receta casera." |

- `fuente` usa siempre el FDC ID, que no se repite entre los dos archivos. Nutrientes, en SR Legacy por `nutrient_id` y en FNDDS por `number`: energía en kcal 1008 / 208 (no la de kJ), proteína 1003 / 203, carbohidratos 1005 / 205, grasa 1004 / 204.
- `unidad` lleva singular y plural: `porción/porciones`.
- `ml` se cuenta como 1 g por ml. Se usa solo en bebidas y sopas; el error es de pocos puntos. Los destilados y licores van en gramos.
- `nota` guarda en el CSV por qué se eligió ese equivalente o esa receta. No se muestra.

**Cantidad.** Entre 200 y 300 alimentos, con estos grupos: panes y facturas, lácteos, carnes por corte, embutidos y fiambres, pollo y pescado, huevos, pastas, arroz y legumbres, empanadas, pizzas y tartas, verduras, frutas, frutos secos, dulces y postres, bebidas con y sin alcohol, aceites y aderezos, suplementos. Se comprobó en los archivos que hay datos de empanadas, dulce de leche, ñoquis, flan, carne empanada y proteína en polvo, y equivalentes de chorizo, morcilla, vacío, medialuna y polenta. No hay de alfajor ni de mate: el alfajor va por receta; el mate amargo, como parecido a un té de hierbas. El script escribe además `data/alimentos-revision.md`, con cada nombre al lado de la descripción de USDA, su origen y sus kcal: Fran mira esa lista antes de publicar.

**El script falla,** sin escribir nada, si un FDC ID no existe, si falta alguno de los cuatro nutrientes, si se repite un `id` o un nombre, si las calorías no están entre 0 y 902 cada 100 g, o si las calorías se alejan más de 25 % y de 20 kcal de `4 × proteína + 4 × carbohidratos + 9 × grasa`. Las excepciones a esta última regla (alcohol, mucha fibra) se marcan en `nota` con `sin-control:` y el motivo.

El README y la pantalla "Tus calorías" dicen: "Valores de USDA FoodData Central."

## 5. Reglas

### 5.1 Días y totales

- El día es el del calendario del teléfono, `AAAA-MM-DD`, y se fija al anotar. Cambiar de huso horario no mueve lo anotado.
- Se puede anotar en hoy y en cualquier día anterior. No en días futuros.
- En `/comida`, y solo ahí, hoy va sin `dia`: las flechas y la vuelta después de anotar sacan el parámetro si el día es hoy. Agregar, cantidad y alimento llevan siempre `dia` y `comida` explícitos, también para hoy, y se los pasan entre sí. El día se recalcula a la medianoche y al volver a la app, así a la mañana siguiente la pantalla abierta muestra el día nuevo. La hora en que la app se ocultó se guarda en el dispositivo, así sobrevive a una recarga. Si pasaron más de 30 minutos o cambió la fecha, la próxima vez que se muestre `/comida` va sin `dia`, se haya vuelto en la pantalla que sea: haber quedado mirando otro día no hace anotar ahí la comida siguiente. Agregar, cantidad y alimento conservan el suyo, y justo después de anotar, guardar o borrar se muestra el día de esa anotación.
- Una anotación empezada conserva el día y la comida con los que se abrió. Buscar, Cantidad y Alimento propio los muestran siempre: "Hoy · Cena", "Ayer · Cena". Si se abrió antes de la medianoche, pasa a decir "Ayer", se guarda en ese día y al terminar se muestra ese día (`/comida?dia=…`).
- Los días se convierten por partes (año, mes y día en hora local), nunca con `new Date(texto)`: una fecha sola se lee en UTC y en Argentina da el día anterior. `formatShortDate` y `daysSince` no reciben estos textos.
- Calorías de una anotación: `gramos × kcal cada 100 g / 100`, redondeado a entero. Los totales suman esos enteros, así lo que se ve siempre da.
- Proteínas: se suman sin redondear y se redondea el total. Si algún alimento del día no tiene el dato: "Proteínas: al menos 74 g". Si no lo tiene ninguno, no se muestra la línea.

### 5.2 Objetivo

- Entre 1.200 y 6.000 kcal, en enteros. Fuera de eso no se guarda: "Escribí un número entre 1.200 y 6.000. Menos de 1.200 necesita seguimiento de un profesional."
- La primera vez el campo empieza vacío, sin ningún número propuesto. Después trae el objetivo vigente. Los botones − y + mueven de a 50 y están apagados mientras esté vacío o en el límite.
- Vale desde hoy. Cada día usa el objetivo más nuevo cuyo día sea igual o anterior. Los días previos al primer objetivo no tienen.
- "Usar sin objetivo" se ve si hay uno vigente y guarda que desde hoy no hay. En ese caso el día dice solo "Poner un objetivo", no "Todavía sin objetivo". Cambiarlo dos veces el mismo día deja solo lo último.

| Día | Con objetivo | Sin objetivo |
|---|---|---|
| Hoy, por debajo | "1.029 kcal te faltan", barra, "Comiste 1.171 de 2.200" | "1.171 kcal hoy", sin barra, "Todavía sin objetivo · Poner uno" |
| Hoy, igual | "0 kcal te faltan", barra llena | |
| Hoy, por encima | "120 kcal sobre tu objetivo", barra llena, "Comiste 2.320 de 2.200" | |
| Otro día | "1.950 kcal", barra, "Tu objetivo era 2.200" | "1.950 kcal" |
| Otro día sin anotaciones | "No anotaste nada", sin barra | "No anotaste nada" |

Nunca hay rojo, advertencias ni felicitaciones por comer más o menos: los colores no cambian al pasar el objetivo.

### 5.3 Buscar

- Sin distinguir mayúsculas ni tildes (`exerciseKey`). Las palabras se separan por todo lo que no sea letra o número, en lo escrito y en los nombres: "coca cola" encuentra "Coca-Cola". Cada palabra escrita tiene que ser el comienzo de una palabra del nombre o de un sinónimo. También coincide en plural: si sin la "s" o "es" final es igual a una palabra entera del alimento ("empanadas" encuentra "Empanada"; "panes" no trae "Panceta"), sin contar las de enlace ("de", "en", "con" y parecidas).
- Orden: primero lo comido en los últimos 90 días, por el día en que se comió y, a igual día, por cuándo se anotó, de lo más nuevo a lo más viejo; después, los nombres que empiezan con lo escrito; después, el resto por nombre. Los propios se mezclan con los de la tabla.
- Sin nada escrito: todos los alimentos distintos de los últimos 90 días, en ese orden. Si no hay ninguno: "Escribí qué comiste."
- Tocar uno comido antes abre la cantidad con la última que se usó: si fue por unidades, la misma cantidad de unidades con el peso actual de la unidad; si ya no tiene unidad, los mismos gramos.
- Un alimento de la tabla o propio usa siempre sus valores actuales. Si estaba en los recientes y ya no existe (un propio borrado), no aparece.
- Con algo escrito se muestran hasta 50 resultados.
- Se desplaza solo la lista: el título, el buscador y "No está" quedan quietos, también con el teclado abierto. Al volver de la cantidad, la lista sigue a la misma altura; al cambiar lo escrito, vuelve arriba. Con el teclado abierto y resultados, "No está" se esconde para dejarle el lugar a la lista; vuelve al cerrar el teclado o si no hay resultados.

### 5.4 Cantidad

- "Unidades" si el alimento tiene unidad (o porción, en los propios) y "Gramos" siempre ("Mililitros" si es `ml`). Arranca en unidades con 1, o en gramos con 100.
- − y + mueven de a media unidad, o de a 10 g. El número también se escribe.
- En todos los campos de Comida la coma es decimal. El punto seguido de exactamente tres cifras es de miles ("2.200", "1.500"), salvo que empiece con cero ("0.125"); en otro caso es decimal. `parseWeight` no sirve acá: lee "2.200" como 2,2.
- Cambiar de una forma a la otra convierte la cantidad. Se muestra con hasta dos decimales, pero mientras no se toque el número se conservan los gramos exactos.
- Más de 0 y hasta 5.000 g. Fuera de eso, el botón se apaga y se dice el motivo.

### 5.5 Alimento propio

- Nombre (hasta 80 caracteres), si la etiqueta habla de 100 g/ml o de porción, tamaño de la porción (obligatorio si es por porción, opcional si no), calorías y proteínas (opcional).
- Un selector dice si es "Sólido (g)" o "Líquido (ml)"; arranca en sólido.
- Se guarda lo que dice la etiqueta, tal como se escribió: los números y si son por 100 g o por porción. Al editar se ve lo mismo, y lo que se ve al tocar Guardar es lo que se guarda. Cambiar la porción o el selector no convierte los números.
- Las calorías cada 100 g se calculan al usarlo, sin redondear: 132 kcal en 30 g son 440; si la porción se corrige a 40 g, son 330. Si los números son por 100 g, cambiar la porción no los afecta. Los límites de abajo se miran sobre ese cálculo.
- Más de 902 kcal cada 100 g no se guarda: "Es más que el aceite puro. Fijate de copiar las kcal y no los kJ." Un valor en kJ menor a eso no se puede detectar: por eso el campo aclara "Usá kcal, no kJ."
- Más de 100 g de proteína cada 100 g no se guarda. El tamaño de la porción va de más de 0 a 2.000 g.
- Se puede editar y borrar desde la pantalla de cantidad. Borrar pide un segundo toque. Lo anotado no cambia en ningún caso. Después de crear o editar se va a su cantidad; después de borrar, a la búsqueda, siempre con el mismo día y comida.

### 5.6 Tus calorías

- **2 semanas:** los últimos 14 días, uno por barra, hoy en un tono más apagado. **3 meses:** 13 semanas de lunes a domingo, con el promedio por día de los días anotados; hoy no entra.
- La línea punteada es el objetivo de cada día (en 3 meses, el del último día de la semana) y tiene cortes donde no había. La referencia dice "Objetivo: 2.200" si fue uno solo y "Tu objetivo" si cambió.
- Tocar una barra muestra la fecha y las calorías. Las 14 entran sin desplazar, así que cada una es más angosta que 44 px: se toca en cualquier punto de su columna, de arriba a abajo. Es la única excepción a esa medida. Un lector de pantalla recibe la lista entera.
- Promedio de los 7 días anteriores a hoy, solo de los anotados, y "6 de 7 días anotados". Un día anotado es el que tiene al menos una anotación. Sin ninguno: "Todavía no hay días para promediar."
- Si no hay ninguna barra para mostrar (también el primer día en "3 meses"): "Cuando anotes lo que comés, acá vas a ver cómo viene."

## 6. Pantallas

Dibujos: artifact privado "Comida: pantallas de la primera entrega" (siete pantallas). Los textos de acá mandan sobre el dibujo. Valen las medidas de siempre: 480 px de ancho máximo, controles de 44 px o más, campos de 16 px o más.

| Ruta | Pantalla |
|---|---|
| `/comida`, `/comida?dia=AAAA-MM-DD` | El día. Sin `dia`, o con uno inválido, futuro o igual a hoy: hoy |
| `/comida/agregar?dia&comida` | Buscar |
| `/comida/cantidad?dia&comida&alimento` | Cantidad de algo nuevo |
| `/comida/anotado/:id` | Cambiar la cantidad de algo ya anotado, o borrarlo |
| `/comida/alimento?dia&comida`, `/comida/alimento/:id?dia&comida` | Alimento propio, nuevo o a editar |
| `/comida/objetivo` | Objetivo |
| `/comida/calorias` | Tus calorías |

En agregar, cantidad y alimento, si falta `dia` o `comida`, o no son válidos, se va a `/comida`.

- **El día.** Las cuatro comidas se ven siempre, en orden, con su total si tienen algo. Cada renglón es un botón de 44 px que abre lo anotado: el dibujo los muestra más juntos. "Hoy", "Ayer" o "sáb 26 dic" entre las flechas; la de avanzar se apaga en hoy.
- **Después de anotar** se muestra el día de la anotación. Volver con el gesto del teléfono no repite la anotación ni pasa de nuevo por la búsqueda.
- **Lo anotado** muestra los valores guardados en la anotación, aunque la tabla haya cambiado. "Guardar" y "Borrar", con un segundo toque para borrar. Si se anotó por unidades, el peso de cada una sale de `grams / units` y se puede pasar a gramos y volver mientras no se guarde. Si se guardó por gramos, solo hay gramos.
- **Si `alimento` o `:id` no existe** (un propio borrado en otro dispositivo): "Ese alimento ya no está." y un enlace a la búsqueda o al día.
- **Dispositivo recién entrado.** Mientras no haya terminado la primera sincronización y no haya nada anotado, va "Trayendo tus datos…" con la misma regla que Hoy (`useFirstSync`), en lugar de "Todavía sin objetivo". Si esa sincronización falló, va el mismo aviso que Hoy, con el enlace a Cuenta. En los dos casos se puede anotar igual.
- **Menú.** Está solo en `/comida`. Las demás rutas van en `HIDDEN_PATHS`, una por una: un prefijo `/comida/` en `HIDDEN_PREFIXES` también lo ocultaría en `/comida`.
- **Cartel de actualizar.** `/comida` se suma a la lista de secciones de `UpdateBanner.tsx`.

## 7. Datos

```ts
type FoodEntry = Stamped & { day: string; meal: 'breakfast' | 'lunch' | 'snack' | 'dinner'; foodId: string; name: string
  grams: number; kcalPer100: number; proteinPer100?: number; units?: number; unitName?: string; measure: 'g' | 'ml' }
type CustomFood = Stamped & { name: string; basis: 'hundred' | 'portion'; kcal: number; protein?: number; portionGrams?: number
  measure: 'g' | 'ml' }   // `kcal` y `protein` son por 100 g o por porción, según `basis`; con 'portion' hace falta `portionGrams`
type CalorieGoal = Stamped & { day: string; kcal?: number }   // id = day; sin `kcal`, desde ese día no hay objetivo
```

- `units` y `unitName` están solo si se anotó por unidades: sirven para mostrar "2 unidades" y para editar. `unitName` guarda el par entero (`unidad/unidades`; en los propios, `porción/porciones`). Hasta 1 va el singular ("0,5 unidad"); más de 1, el plural ("1,5 unidades").
- El `id` de un objetivo es su día: ponerlo en dos dispositivos el mismo día deja uno solo, el más nuevo.
- `foodId` es el de la tabla o el de un alimento propio (`newId()`). No hay choque: los de la tabla no tienen forma de UUID.
- `meal`, `measure` y `basis` se validan como texto en los dos lados, para poder sumar valores después. Una comida que la app no conoce se muestra en "Otras", al final, y se cuenta en el total. Un alimento propio con un `basis` que no conoce, o por porción sin `portionGrams`, no aparece en la búsqueda.

**Tablas locales, versión 5:** `foodEntries: 'id, day'`, `customFoods: 'id'`, `calorieGoals: 'id'`. El cursor de sincronización se guarda en `meta` con una clave que lleva las tablas que se sincronizan (`syncCursor:<tablas>`): una app que conocía menos ignora las filas del resto pero avanza su cursor, y puede seguir escribiéndolo (una página vieja abierta, o una versión anterior publicada de nuevo). Así ese cursor no se usa y, al sumar una tabla, el dispositivo vuelve a bajar todo una vez.

**Migración `006_food.sql`:** `food_entries`, `custom_foods` y `calorie_goals`, con el patrón de las demás (clave `(owner_id, id)`, índice `(owner_id, rev)`, sin claves foráneas). Los números van en `double precision`; `day`, en `text`. El servidor valida lo mismo que el respaldo: `day` es una fecha que existe, con la misma regla que lo tomado en Avisos (del año 1 al 9999), `grams`, `units` y `portionGrams` mayores a 0, y calorías y proteínas de 0 o más. Los límites de la sección 5 son solo de la pantalla: un cambio futuro no tiene que trabar filas viejas.

**Repositorio `FoodRepo`:** `entriesForDay`, `entriesBetween`, `recentFoods`, `addEntry`, `updateEntry`, `removeEntry`, `customFoods`, `saveCustomFood`, `removeCustomFood`, `goals`, `setGoal`. Los días se leen por índice, nunca la tabla entera (salvo el recordatorio de respaldo, que filtra por `createdAt`).

Lugares que recorren o listan tablas:

| Lugar | Qué se hace |
|---|---|
| `track.ts`, `annotateExisting` | Lista fija con las cinco tablas originales (lo hacen también FUN-3 y FUN-7) |
| `apply.ts`, borrados | La rama de rutinas se limita a sus tres tablas |
| `engine.ts`, `PUT_ORDER` | Las tres al final; el orden entre ellas no importa |
| `backup.ts` y `backupService.ts` | Opcionales, cada una por separado. "No la trae" es que falta la clave: ahí vale y no se tocan ni sus filas ni sus anotaciones pendientes. Una lista vacía sí la trae, y reemplaza. `exportBackup` las incluye siempre |
| `BackupPanel.tsx` | Si falta la clave `foodEntries`, la confirmación suma "Lo que anotaste en Comida queda como está.", la frase general pasa a "Se reemplazan los demás datos en todos tus dispositivos" y el botón a "Reemplazar los demás datos". Si está, aunque sea vacía, suma las anotaciones a las dos cuentas: las del respaldo y las que hay hoy en el teléfono. Convive con lo de RM y avisos: si el archivo trae avisos, la frase general suma ", también los avisos y lo tomado,"; si no los trae y en el teléfono hay, se agrega "Los avisos y lo tomado quedan como están." |
| `transfer.ts` | Nada: recorre `SYNCED_TABLES`. `offerFor` mira solo el espacio sin cuenta, donde no se puede usar Comida. Una cuenta creada de nuevo pasa todo sin contar: se prueba con una base que tenga solo comida |
| `backupReminderDue` | También cuentan las anotaciones de comida hechas después del último respaldo |
| `scheduler.ts` | Los cambios en las tres tablas se suben enseguida y no a los 5 segundos: anotar y bloquear el teléfono es lo normal, y ahí iOS frena la app. Es el mismo mecanismo que usan los avisos |
| `e2e/apoyo.ts`, `rows.py`, `test_validacion.py`, `validacion.json` | Las tablas nuevas, también en `EMPTY` de `e2e/cuentas.spec.ts`. `validacion.json` suma grupos para `day`, para números mayores a 0 y para números de 0 o más. También las listas escritas a mano de `test_owner.py`, `test_sync.py` y `test_auth.py`: si no se tocan no fallan, pero el borrado de cuenta y el aislamiento quedan sin probar. El respaldo viejo de prueba no se regenera |

El borrado de cuenta usa `TABLES` del servidor y no necesita cambios.

**Privacidad.** Lo anotado va a la cuenta de cada persona, como los entrenamientos, y a ningún otro lado. Buscar no manda nada afuera. Ni el repo ni las pruebas llevan datos reales.

## 8. Casos

| Situación | Qué pasa |
|---|---|
| Sin señal | Todo anda; se sincroniza después |
| La misma anotación cambiada en dos dispositivos | Gana la más nueva, entera |
| Se anota lo mismo en dos dispositivos | Quedan dos: no se puede saber si son dos porciones |
| Borrar un alimento propio en uso | Lo anotado queda igual y se puede editar o borrar |
| Dos propios con el mismo nombre | Se permiten; se distinguen por las calorías |
| Se viaja a un huso donde todavía es ayer | Lo anotado en el día nuevo no se ve hasta que ahí cambie la fecha. Límite aceptado |
| Un día a medio anotar | Baja el promedio. Límite aceptado: la app no puede saberlo |
| Segundo dispositivo que se actualiza a esta versión | Hasta que termina de bajar puede decir "Todavía sin objetivo" aunque haya uno. Límite aceptado: pasa una sola vez y se puede anotar igual |
| Quien usa solo Comida y no tiene rutina | No ve el recordatorio de respaldo, que está debajo de la rutina en Hoy. Límite aceptado: sus datos están en la cuenta |
| No se puede guardar | "No se pudo guardar. Probá de nuevo." y no se pierde lo escrito |
| App nueva y servidor sin migrar | Falla toda la sincronización, también la de entrenamientos: `_news` consulta todas las tablas en cada pedido. Por eso se migra antes de publicar, y la base de la vista previa, antes de probarla |

## 9. Plan

Cada tarea: prueba primero, solo los archivos de prueba que toca, un commit. Agentes `sonnet`, de a uno.

1. **Tabla de alimentos.** CSV, script y `foods.json`. Pruebas del script en `server/tests` (es la única carpeta que corre `pytest`), con archivos chicos inventados: cada motivo de falla y los tres orígenes. Prueba de la app: el JSON respeta los límites y todos los `id` son únicos.
2. **Dominio** (`src/domain/food/`). Días, totales, objetivo vigente, búsqueda, cantidades, etiqueta y evolución. Pruebas: cambio de día, redondeos que tienen que sumar, objetivo que cambia, semanas incompletas, kJ, tildes, "2.200" y "1.500". El trabajo "App" de `.github/workflows/pruebas.yml` pasa a correr con `TZ=America/Argentina/Buenos_Aires`: en UTC, el error de leer mal una fecha sola no se ve.
3. **Datos en la app.** Tipos, versión 5, sincronización, respaldo, traspaso, repositorio y hooks. Pruebas: abrir bases de las versiones 1, 2, 3 y 4, con datos, cursor y pendientes; cursor de una versión con menos tablas sin usar; respaldo con la lista vacía y datos locales; respaldo viejo y nuevo; cuenta creada de nuevo con solo comida; las tablas en las corridas al azar.
4. **Servidor.** Migración 006, modelos, `TABLES`. Pruebas: ida y vuelta, objetivo sin `kcal`, borrado, aislamiento entre cuentas, filas inválidas.
5. **El día y el menú.** Pruebas de volver a la app, siempre tocando después una comida y mirando en qué día queda: al día siguiente; al día siguiente habiendo quedado en uno anterior; el mismo día, a los 31 minutos, habiendo quedado en ayer; a los 5 minutos, que sigue en ayer; al día siguiente, habiendo quedado en Agregar de ayer y yendo atrás; recargando `/comida?dia=…` de ayer al día siguiente; y a la mañana, después de guardar a las 0:10 una cena empezada antes de la medianoche.
6. **Buscar, cantidad y lo anotado.**
7. **Alimento propio.** Incluye corregir solo la porción en los dos tipos de alimento, y cambiar el selector.
8. **Objetivo.**
9. **Tus calorías.**
10. **README y navegador.** Recorrido en el puerto 4330 con la API en el 8330: poner objetivo, anotar por unidad y por gramos, cargar un propio, editar, borrar, cortar la señal, anotar, volver y verlo en un segundo dispositivo. Capturas a 390 y 320 px con nombres largos.

Después: suite completa, revisión de todo el cambio por alguien que no lo vio, arreglos, y parar antes del push.

**Orden de merge previsto:** cartel y dibujos, RM (base local 3, migración 004), avisos (4 y 005), comida (5 y 006). Si cambia, se renumera antes del PR: un teléfono que ya pasó a una versión más alta no corre después una más baja.

**Publicar (con OK de Fran en el momento):** primero la migración 006 en Neon, que no afecta a la versión publicada; después el merge.

**Volver atrás:** no se publica la versión anterior. Se publica una que saca las pantallas y conserva las tablas en la base local, la sincronización, el respaldo y el servidor. Con la anterior, una anotación pendiente trabaría la sincronización de ese teléfono. Por eso los datos (tareas 3 y 4) van en commits separados de las pantallas.

## 10. A criterio de quien construye

Nombres internos, reparto en componentes, íconos y espaciados, dentro del estilo actual, con coma decimal, punto de miles y voseo.

## 11. Revisión

| Ronda | Graves | Altos | Medios | Bajos | Lo principal |
|---|---|---|---|---|---|
| 1 | 0 | 2 | 8 | 8 | A la mañana se podía anotar el desayuno en ayer; la lista de recientes era corta para lo prometido; un servidor sin migrar corta toda la sincronización. Se aceptó todo |
| 2 | 0 | 1 | 3 | 6 | Editar un alimento propio perdía la anotación empezada; anotar cruzando la medianoche; un respaldo con comida vacía borraba con un aviso falso. Se aceptó todo; dos bajos quedan como límites en la sección 8 |
| 3 | 0 | 1 | 1 | 7 | Corregir la porción de un alimento propio guardaba otras calorías que las que se veían: ahora se guarda la etiqueta tal cual. Se aceptó todo |
| 4 | 0 | 1 | 1 | 4 | Quedar mirando "Ayer" y volver más tarde el mismo día anotaba en ayer: ahora vuelve a hoy a los 30 minutos. Se aceptó todo |
| 5 | 0 | 0 | 1 | 3 | Otros dos caminos para quedar en un día anterior: volver en otra pantalla y una recarga de iOS. Se aceptó todo |

Corte normal: la quinta no trajo graves ni altos. Sin verificar hasta construir: cuándo frena o recarga la página un iPhone real.
