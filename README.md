# Gimnasio

[![Pruebas](https://github.com/franMenem/app-gim/actions/workflows/pruebas.yml/badge.svg?event=pull_request)](https://github.com/franMenem/app-gim/actions/workflows/pruebas.yml)

App web para seguir una rutina de gimnasio serie por serie: se carga desde un CSV, registra peso y repeticiones y guarda el historial de cada ejercicio. Se usa con una cuenta y, una vez adentro, funciona sin señal.

**Pensada solo para celular.** Se instala como PWA (en iPhone: Safari, Compartir, Agregar a inicio). En una computadora abre, pero no está diseñada para eso.

| Inicio | Día en curso | Descanso |
|---|---|---|
| <img src="docs/capturas/inicio.png" width="240" alt="Inicio con el día sugerido"> | <img src="docs/capturas/dia.png" width="240" alt="Sesión en curso con un par de ejercicios"> | <img src="docs/capturas/descanso.png" width="240" alt="Cronómetro de descanso"> |
| **Cómo se hace** | **Historial** | **Rutina completa** |
| <img src="docs/capturas/como-se-hace.png" width="240" alt="Croquis animado y cuidados de un ejercicio"> | <img src="docs/capturas/historial.png" width="240" alt="Historial y gráfico de un ejercicio"> | <img src="docs/capturas/rutina.png" width="240" alt="Todos los días de la rutina"> |

| Entrar | Mis rutinas | Agregar rutina | Cuenta |
|---|---|---|---|
| <img src="docs/capturas/entrar.png" width="180" alt="Usuario y contraseña para entrar"> | <img src="docs/capturas/mis-rutinas.png" width="180" alt="La rutina en uso y las guardadas"> | <img src="docs/capturas/agregar-rutina.png" width="180" alt="Elegir el archivo de una rutina"> | <img src="docs/capturas/cuenta.png" width="180" alt="Sincronización, contraseña, respaldo y Salir"> |

Las capturas usan la rutina de demostración y datos inventados.

## Qué hace

- Importa rutinas desde CSV y marca los errores por fila. Guarda varias, con una en uso.
- Sugiere el día que toca y muestra la semana de la rutina. La semana se elige en Rutina y no avanza sola: cada entrenamiento queda anotado con la semana que se veía y, al completar todos los días, pregunta si pasás a la siguiente o seguís en la misma.
- Registra cada serie con el peso y las repeticiones de la vez anterior ya cargados.
- Maneja pares y superseries, y permite juntar ejercicios solo por la sesión.
- Cambia un ejercicio por una de sus alternativas.
- Tiene cronómetro de descanso y mantiene la pantalla encendida durante la sesión.
- Muestra un croquis animado y los cuidados de los ejercicios que tiene en su catálogo.
- Al cerrar la sesión pregunta cómo quedó cada lesión cargada en el perfil (opcional) y permite anotar una nota.
- En **Perfil**, dentro de Cuenta, se anotan las lesiones propias y el peso corporal. Un ejercicio marcado **Con peso corporal** (dominadas, fondos) calcula los porcentajes sobre tu peso más el lastre y muestra solo el lastre a poner.
- Muestra el historial de cada ejercicio, con un gráfico.
- Guarda tu RM de cada ejercicio y propone subirlo. Si la carga es un porcentaje, calcula los kilos. En **Progreso** se ve la última vez, cuánto cambió y el RM.
- En **Avisos** armás recordatorios de suplementos, con días y hasta 6 horas por aviso. Llegan al teléfono con la app cerrada (en iPhone, desde iOS 16.4 y con la app instalada), y lo tomado queda en un historial, que dice 2/3 si faltó una toma. Si activás la cuenta, con la dosis y lo que tenés, descuenta cada toma, muestra para cuántos días alcanza y avisa cuando queda poco.
- Anota **carreras**, seguidas o por pasadas, con distancia, tiempo y ritmo. Se cargan a mano: no usa GPS ni toma datos del reloj. Desde un día, además, dan por hechas las series del ejercicio; en **Carrera** (desde Progreso) se ven los kilómetros de la semana y cómo viene el ritmo.
- En **Comida** se anota lo que comés, se ven las calorías y proteínas del día contra un objetivo que ponés vos y cómo venís en 2 semanas o 3 meses.
- Al cambiar el nombre de un ejercicio pregunta si es el mismo. Si lo es, se cambia en todas las rutinas y el historial, el RM y el dibujo siguen con el nombre nuevo, sin tocar ninguna serie anotada; en la pantalla del ejercicio, **Separar** lo deshace.
- Permite editar la rutina, exportarla a CSV y hacer o restaurar un respaldo de todos los datos, con los RM, los avisos, la comida, la dieta y las carreras. Restaurar uno hecho antes de que existiera alguna de esas partes deja esa parte como está.

## Comida

Se busca en una tabla de 300 alimentos que viaja con la app, se carga uno propio desde la etiqueta o se escanea el código de barras de un envasado. Lo que se busca no sale del teléfono. Los días ya anotados no cambian si después se corrige un alimento.

- **Código de barras:** con la cámara, con una foto del código o escribiendo el número. Los datos salen de [Open Food Facts](https://world.openfoodfacts.org/), los carga la gente (licencia [ODbL](https://opendatacommons.org/licenses/odbl/1-0/)) y conviene compararlos con la etiqueta. Si el producto no está o no trae calorías, se carga una vez desde la etiqueta y queda guardado con su código.
- **Lo que sale al escanear:** es la excepción a lo de arriba. Open Food Facts recibe el número del código, la dirección de internet, el dominio de la app y el tipo de navegador; nunca la cuenta ni lo que comés.
- Todo anda sin señal menos buscar un producto nuevo y leer una etiqueta con una foto. Los ya comidos o cargados se anotan igual.
- El código se lee en el teléfono con [zxing-wasm](https://github.com/Sec-ant/zxing-wasm) (MIT), que usa [zxing-cpp](https://github.com/zxing-cpp/zxing-cpp) (Apache-2.0); la imagen no se manda a ningún lado.
- **Foto de la etiqueta:** al cargar un alimento propio se le puede sacar una foto a la tabla nutricional; la IA completa los números, los comparás con el paquete y nada se guarda hasta tocar **Guardar**. Cada lectura cuesta plata, así que es solo de la cuenta dueña, con un tope por mes de 100 fotos y USD 5.
- **Lo que sale con la foto:** a diferencia del código de barras, la foto sí sale del teléfono. Se achica, se le sacan la ubicación y los demás metadatos, y el servidor se la manda a Anthropic para leerla. No se guarda en el teléfono ni en la base. Anthropic no entrena con ella y la borra dentro de los 30 días, salvo excepciones legales o de seguridad.

- Los valores salen de [USDA FoodData Central](https://fdc.nal.usda.gov/) (dominio público), de dos de sus bases: **SR Legacy** (abril de 2018) y **FNDDS** (octubre de 2024). Los nombres son de acá; donde USDA no tiene el alimento, se usa uno parecido o una receta casera, y la app lo dice.
- Son promedios: cambian según la receta y el tamaño. No reemplazan a un profesional.
- La app no calcula ni recomienda un objetivo de calorías. Se usa con el que ponés o sin ninguno.
- **Tu dieta:** se puede cargar la propia (opciones por comida y pautas en texto libre) y anotar desde ahí con un toque. La app no arma dietas ni da indicaciones. Lo que se anota sin cantidad no tiene calorías: ese día el total dice "al menos" y no dice cuánto falta.

La tabla se arma desde `data/alimentos.csv`, que es la lista elegida a mano. Para regenerarla hay que bajar de la [página de descargas de USDA](https://fdc.nal.usda.gov/download-datasets) el ZIP de SR Legacy en CSV (abril de 2018) y el de FNDDS en JSON (octubre de 2024, el que trae `surveyDownload.json`), sin descomprimirlos ni agregarlos al repo:

```bash
python3 -I scripts/alimentos.py <zip de SR Legacy> <zip de FNDDS>
```

El script comprueba que sean esos archivos y, si algo no cierra, lista los errores y no escribe nada. Si sale bien, escribe `src/data/foods.json` y `data/alimentos-revision.md`. Antes de publicar, en esa lista hay que mirar que cada nombre corresponda a la descripción de USDA que tiene al lado, que el origen (directo, parecido o receta) sea cierto y que las kcal y el peso de la unidad sean razonables.

## Agua

En Hoy se suma un vaso o una botella con un toque y se puede deshacer lo último. En `/agua` están lo de hoy y los últimos 14 días, y en Ajustes el objetivo por día y el tamaño del vaso y de la botella. Anda sin señal y se sincroniza con tu cuenta.

- La app no calcula ni recomienda cuánta agua tomar. Se usa con el objetivo que ponés o sin ninguno.
- Se guarda lo que anotás: cuántos mililitros, qué día y a qué hora.

## Cómo está hecha

React, TypeScript, Vite, Tailwind, Dexie (IndexedDB), Papa Parse y vite-plugin-pwa. Las pruebas usan Vitest y Playwright.

Los datos viven primero en el teléfono, en IndexedDB: en un gimnasio la señal suele ser mala y registrar una serie no puede depender de un servidor. El código está separado en tres capas: reglas (`src/domain`), acceso a datos (`src/data`) y pantallas (`src/app`, `src/components`).

Las cuentas y la sincronización usan un servidor en Python con FastAPI y una base Postgres en Neon. La app y el servidor se publican juntos en Vercel.

## Cuentas

Hace falta una cuenta para usar la app: sin entrar solo se ve la pantalla **Entrar**. Tu historial se guarda en el servidor y lo ves igual en todos tus dispositivos. **Cuenta** se abre desde el círculo con tu inicial, en Mis rutinas: ahí están la sincronización, la contraseña, el respaldo y Salir.

- Se entra con usuario y contraseña. No se pide mail.
- No hay registro abierto: cada persona crea la suya desde un link de invitación, que sirve una sola vez. La cuenta dueña invita, da links para cambiar la contraseña y puede suspender a alguien.
- Cada cuenta usa su propia base local. Dos personas pueden compartir un teléfono y cada una ve solo lo suyo.
- Las versiones anteriores se podían usar sin cuenta. Si un teléfono tiene datos de esa época, no se borran: Entrar avisa, deja bajar un respaldo y, al entrar, la app pregunta si son tuyos antes de sumarlos. Un entrenamiento que quedó abierto se termina o se descarta ahí mismo.
- En el iPhone conviene instalar la app antes de entrar: la app instalada y Safari guardan sus datos por separado.
- Hace falta señal para entrar, también después de salir. Una vez adentro, sin señal se entrena igual y lo pendiente se sube después.

### Qué se guarda y quién lo ve

| Dónde | Qué |
|---|---|
| Servidor | El usuario, la huella de la contraseña (`scrypt`, nunca la contraseña), si es la cuenta dueña o está suspendida, y lo de cada cuenta: rutinas, sesiones, series, RM, carreras, avisos y lo tomado (con las horas, las dosis y las compras de los suplementos), y lo de Comida (lo anotado, los alimentos propios, los objetivos de calorías, la dieta y sus pautas). También los datos de salud del perfil: lesiones y cómo quedaron, peso corporal y los ejercicios marcados con peso corporal. De la cuenta dueña, también sus análisis de laboratorio: fecha, laboratorio, nota y cada resultado con su unidad, su referencia y la marca del laboratorio; no se guardan fotos ni archivos, el servidor no acepta análisis de otras cuentas, y al borrar uno se vacía su contenido (quedan su identificador y las fechas de carga y de borrado). Si un teléfono tiene los avisos prendidos, también su dirección para notificaciones y su zona horaria. Por cada lectura de una etiqueta, la función, el mes, el modelo, el costo, el estado, la fecha y la cuenta; nunca la foto ni lo leído. Al borrar una cuenta, esas filas quedan sin decir de quién eran |
| Servidor, un rato | La huella de cada link de un solo uso y los intentos fallidos de ingreso (usuario y huella de la dirección de red; lo de más de un día se borra) |
| Dispositivo | Los datos de cada cuenta que entró ahí y los que hayan quedado de cuando se usaba sin cuenta. No se guarda ninguna contraseña. De los análisis, además, la carga sin terminar; en el respaldo que descargás van sin cifrar |

- Desde la app, cada cuenta ve solo lo suyo. En pantalla, la cuenta dueña ve los nombres de usuario, no los entrenamientos, los avisos ni la comida. Pero como puede generar un link de contraseña, podría usarlo para entrar a la cuenta de otra persona; esa persona se enteraría porque su contraseña deja de andar.
- Quien administra la base de datos sí puede leer todo lo que hay en ella, entrenamientos, avisos, lo que comés, tus lesiones, tu peso y los análisis incluidos.
- **Salir no borra la copia del dispositivo.** La app no la muestra sin la contraseña, pero alguien con conocimientos y el teléfono desbloqueado podría leerla.
- No hay recuperación por mail: si te olvidás la contraseña, le pedís un link a quien te invitó.

El detalle está en [el diseño de las cuentas](docs/superpowers/specs/2026-12-28-cuentas-design.md).

## Correrla en local

Hace falta Node (probada con Node 24).

```bash
npm ci
npm run dev        # desarrollo, en http://localhost:5173
npm run build      # build de producción
npm run preview    # sirve el build
```

Eso muestra solo la app, que se queda en Entrar: para pasar hacen falta el servidor y una cuenta. Lo más simple es `npm run probar-nube`, que levanta todo con cuentas de prueba (ver [Probar las cuentas en tu máquina](#probar-las-cuentas-en-tu-máquina)).

Para probar la rutina de demostración, importá `data/rutina-demo.csv` desde Mis rutinas → Agregar rutina.

## Pruebas

```bash
npm test                          # pruebas unitarias y de pantallas
npx playwright install webkit     # una sola vez
npm run build && npm run e2e      # recorrido completo en un navegador sin interfaz
```

Para ir más rápido mientras se trabaja:

```bash
npm test -- src/data/sync         # solo los archivos cuya ruta coincida
npm run e2e -- comida             # un solo recorrido (después de `npm run build`)
npm run e2e -- --workers=2        # si la máquina está cargada: más lento y con menos memoria
```

Las corridas al azar de cuentas están repartidas en `src/data/accounts/random1.test.ts` a `random4.test.ts`. Para explorar otras semillas: `AZAR_RUNS=2000 AZAR_SEED=1000 npm test -- src/data/accounts/random`.

Para el servidor hacen falta además [uv](https://docs.astral.sh/uv/), Python 3.14 y PostgreSQL 15:

```bash
uv sync
npm run test:api       # pruebas del servidor, en 4 procesos
npm run probar-nube    # app y servidor en local, con una base propia
```

Para correr una sola prueba del servidor o depurarla, sin repartir: `npm run test:api -- -n0 -k parte_del_nombre`.

`npm run e2e` también necesita todo eso: `actualizar.spec.ts`, `agua.spec.ts`, `avisos.spec.ts`, `codigo.spec.ts`, `comida.spec.ts`, `correr.spec.ts`, `cuentas.spec.ts`, `dieta.spec.ts`, `entrar.spec.ts`, `etiqueta.spec.ts`, `nube.spec.ts`, `perfil.spec.ts`, `renombrar.spec.ts`, `rm.spec.ts` y `sesion.spec.ts`, en `e2e/`, levantan el servidor de verdad.

### En GitHub

Cada PR hacia `main` corre solo dos grupos: **App** y **Servidor** (con Postgres 18, como la base publicada). `main` se publica sola en Vercel, así que un ruleset no deja que entre nada sin los dos en verde y con la rama al día. Los recorridos del navegador no corren en los PR: se lanzan a mano desde Actions (**Pruebas** → **Run workflow**) o en la compu con `npm run e2e`. Si un recorrido del navegador falla, la carpeta `recorridos` de esa corrida tiene la grabación, que se abre con `npx playwright show-trace`.

```bash
git fetch origin && git rebase origin/main    # poner la rama al día
git push origin <commit probado>:main         # mergear: publica la app
```

Los botones de GitHub que crean commits ("Merge", "Update branch") firman con el mail de la cuenta. Antes de usarlos conviene activar "Keep my email addresses private" en Settings → Emails.

En una emergencia, el bloqueo se apaga en Settings → Rules → Rulesets, pasando el ruleset a "Disabled". Después hay que volver a activarlo.

Si cambian las dependencias del servidor, `api/requirements.txt`, que es lo que instala Vercel, se regenera con el comando que muestra la prueba al fallar.

## Probar las cuentas en tu máquina

```bash
npm run probar-nube               # en http://localhost:4300
npm run probar-nube -- --red      # además, desde el teléfono en la misma red Wi-Fi
```

El script (`scripts/probar_nube.py`) compila la app, levanta un Postgres propio en la carpeta `.nube-local/`, crea dos cuentas de prueba (`duenia`, que es la dueña, y `ana`) y al arrancar muestra la dirección y con qué entrar. No usa `.env.local`, ni Neon, ni un Postgres que ya tengas andando. Se apaga con Ctrl+C; para empezar de cero, borrá `.nube-local/`.

Para ver el circuito completo: entrá como `duenia`, abrí **Cuenta** y ahí **Personas**, invitá a alguien y abrí el link en una ventana privada.

## Secretos y comandos de cuentas

Para usar una base de verdad hacen falta `DATABASE_URL`, `DATABASE_URL_UNPOOLED` y `COOKIE_SECRET`; para que los avisos lleguen al teléfono, además `VAPID_PRIVATE_KEY`; para leer etiquetas con una foto, `ANTHROPIC_API_KEY`, que es opcional: sin ella la app anda igual y la lectura figura como no disponible (ver `.env.example`). Los cargás vos, a mano: en Vercel para la app publicada y en `.env.local` en tu máquina, que git ignora. Nunca van al código ni se pegan en un chat.

Lo que no se puede hacer desde la app se hace con un comando, que muestra a qué base va y pide confirmación:

```bash
uv run --env-file .env.local python -m server.migrate                                               # crea las tablas: va primero
uv run --env-file .env.local python -m server.accounts primera-cuenta --app <dirección de la app>   # link para crear la cuenta dueña
uv run --env-file .env.local python -m server.accounts recuperar <usuario> --app <dirección>        # link de contraseña
uv run --env-file .env.local python -m server.accounts borrar <usuario>                             # borra la cuenta y sus datos del servidor
```

### Si hay que tocar la base

- **Si restaurás la base** (una copia o un punto anterior), es obligatorio cambiar su identificador antes de volver a abrirla a los dispositivos, desde el editor SQL de Neon: `update server_identity set id = gen_random_uuid()::text;`. Así todos los teléfonos vuelven a subir lo suyo; la app no siempre puede notarlo sola, y si alguno sincroniza antes del cambio puede que otro nunca suba lo que la base perdió. Las cuentas creadas después del punto restaurado ya no están: hay que crearlas de nuevo.
- **Si la rehacés desde cero** (sin las cuentas), hay que volver a crear las cuentas y, en cada teléfono, entrar y contestar que sí a "Tu cuenta se creó de nuevo. ¿Sumarle lo que hay en este teléfono?".

## Formato del CSV

Una fila por ejercicio, con encabezados. Ejemplo completo: [`data/rutina-demo.csv`](data/rutina-demo.csv).

| Columna | Obligatoria | Contenido |
|---|---|---|
| `dia` | sí | Agrupa los ejercicios de un día |
| `titulo_dia` | no | Título del día |
| `aviso_dia` | no | Aviso del día |
| `bloque` | sí | Sección dentro del día |
| `ejercicio` | sí | Nombre |
| `series` | sí | Entero, 1 o más |
| `reps` | sí | Repeticiones o tiempo: `5`, `8-10`, `30 seg` |
| `tempo` | no | Tempo |
| `carga` | no | Carga objetivo: texto libre, o un porcentaje de tu RM (el máximo de una repetición) para que la app calcule los kilos: `75%`, `70/75/80%` (uno por serie) o `Sem 1-2: 70% · Sem 3-4: 75%` |
| `descanso_seg` | no | Segundos; vacío es sin cronómetro |
| `grupo` | no | Filas seguidas con el mismo valor forman un par o superserie |
| `notas` | no | Notas técnicas |
| `alternativas` | no | Separadas con `\|`; una nota opcional después de `::` |

## Aviso

No es consejo médico ni nutricional, ni reemplaza a un profesional. La rutina de demostración es solo un ejemplo del formato.
