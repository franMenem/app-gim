# Gimnasio

App web para seguir una rutina de gimnasio serie por serie: se carga desde un CSV, registra peso y repeticiones y guarda el historial de cada ejercicio. Funciona sin señal.

**Pensada solo para celular.** Se instala como PWA (en iPhone: Safari, Compartir, Agregar a inicio). En una computadora abre, pero no está diseñada para eso.

| Inicio | Día en curso | Descanso |
|---|---|---|
| <img src="docs/capturas/inicio.png" width="240" alt="Inicio con el día sugerido"> | <img src="docs/capturas/dia.png" width="240" alt="Sesión en curso con un par de ejercicios"> | <img src="docs/capturas/descanso.png" width="240" alt="Cronómetro de descanso"> |
| **Cómo se hace** | **Historial** | **Rutina completa** |
| <img src="docs/capturas/como-se-hace.png" width="240" alt="Croquis animado y cuidados de un ejercicio"> | <img src="docs/capturas/historial.png" width="240" alt="Historial y gráfico de un ejercicio"> | <img src="docs/capturas/rutina.png" width="240" alt="Todos los días de la rutina"> |

Las capturas usan la rutina de demostración y datos inventados.

## Qué hace

- Importa rutinas desde CSV y marca los errores por fila. Guarda varias, con una activa.
- Sugiere el día que toca y muestra la semana del plan.
- Registra cada serie con el peso y las repeticiones de la vez anterior ya cargados.
- Maneja pares y superseries, y permite juntar ejercicios solo por la sesión.
- Cambia un ejercicio por una de sus alternativas.
- Tiene cronómetro de descanso y mantiene la pantalla encendida durante la sesión.
- Muestra un croquis animado y los cuidados de los ejercicios que tiene en su catálogo.
- Al cerrar la sesión permite anotar dolor de talón y de rodilla (opcional) y una nota.
- Muestra el historial de cada ejercicio, con un gráfico.
- Permite editar la rutina, exportarla a CSV y hacer o restaurar un respaldo de todos los datos.

## Cómo está hecha

React, TypeScript, Vite, Tailwind, Dexie (IndexedDB), Papa Parse y vite-plugin-pwa. Las pruebas usan Vitest y Playwright.

Los datos viven primero en el teléfono, en IndexedDB: en un gimnasio la señal suele ser mala y registrar una serie no puede depender de un servidor. El código está separado en tres capas: reglas (`src/domain`), acceso a datos (`src/data`) y pantallas (`src/app`, `src/components`).

La sincronización con una base Postgres en Neon, con un servidor en Python y FastAPI, está en desarrollo en la rama `neon-ia`.

## Correrla en local

Hace falta Node (probada con Node 24).

```bash
npm ci
npm run dev        # desarrollo, en http://localhost:5173
npm run build      # build de producción
npm run preview    # sirve el build
```

Para probar la rutina de demostración, importá `data/rutina-demo.csv` desde Mis rutinas.

## Pruebas

```bash
npm test                          # pruebas unitarias y de pantallas
npx playwright install webkit     # una sola vez
npm run build && npm run e2e      # recorrido completo en un navegador sin interfaz
```

En la rama `neon-ia` hacen falta además [uv](https://docs.astral.sh/uv/), Python 3.14 y PostgreSQL 15:

```bash
uv sync
npm run test:api       # pruebas del servidor
npm run probar-nube    # app y servidor en local, con una base propia
```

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
| `carga` | no | Carga objetivo, texto libre |
| `descanso_seg` | no | Segundos; vacío es sin cronómetro |
| `grupo` | no | Filas seguidas con el mismo valor forman un par o superserie |
| `notas` | no | Notas técnicas |
| `alternativas` | no | Separadas con `\|`; una nota opcional después de `::` |

## Aviso

No es consejo médico ni reemplaza a un profesional. La rutina de demostración es solo un ejemplo del formato.
