# Neon y dibujos con IA — Diseño de las etapas 2 y 3

- **Fecha:** 26/12/2026
- **Estado:** pendiente de revisión de Fran
- **Se apoya en:** `2026-10-15-app-gimnasio-design.md` (v1) y el catálogo de croquis de `src/domain/figures/`
- **Reemplaza:** la decisión de guardar los datos solo en el teléfono

## 1. Qué se busca

1. **Neon (etapa 2).** Los datos de Fran viven en una base Postgres en Neon y se ven iguales en el iPhone y en la compu. En el gimnasio todo sigue funcionando sin señal.
2. **Dibujos con IA (etapa 3).** Al cargar una rutina con ejercicios que no tienen croquis, la app los genera sola con la API de Claude y los guarda para siempre.

**Éxito de la etapa 2:** una sesión hecha en modo avión en el iPhone aparece completa en la compu al volver la señal, sin series perdidas ni repetidas.

**Éxito de la etapa 3:** al importar una rutina con ejercicios nuevos, cada uno tiene su croquis, y Fran aprueba al menos 8 de cada 10 sin pedir cambios.

## 2. Decisiones

| Tema | Decisión |
|---|---|
| Base | Neon (Postgres), plan gratis: 1 GB por proyecto. Se duerme sin uso y despierta sola |
| Servidor | Python con FastAPI, en la carpeta `api/` del mismo proyecto, publicado en Vercel |
| Teléfono | La base local (Dexie) sigue siendo la que usan las pantallas. Neon se sincroniza por detrás |
| Acceso | Un código personal que se ingresa una sola vez por dispositivo. Sin usuarios ni contraseñas |
| Modelo | Claude Opus 5.6, a comparar con Sonnet 5.6 (mitad de precio) antes de decidir |
| Dibujos con IA | Quedan "sin revisar" hasta que Fran los aprueba |

**Por qué el servidor en Python:** las pantallas siguen en TypeScript, y todo lo que corre en el servidor queda en el lenguaje que Fran está estudiando.

**Por qué no Neon directo desde la app:** la clave de la base quedaría dentro de la app, a la vista de cualquiera que abra el link.

## 3. Cómo encaja

```
iPhone / compu                        Vercel                     Neon
pantallas → base local (Dexie)
              ↕ sincronizador  ──►  /api/sync    (Python)  ──►  Postgres
              ↕ dibujos        ──►  /api/figures (Python)  ──►  Postgres
                                          └──►  API de Claude
```

Las pantallas no cambian: siguen leyendo y escribiendo por los repositorios de `src/data/`. Lo nuevo queda en `src/data/sync/` y en `api/`.

## 4. Etapa 2: Neon

### Tablas
Las mismas cinco del teléfono (`routines`, `routine_days`, `routine_items`, `sessions`, `set_logs`), con iguales campos, más estos en cada una:

| Campo | Para qué |
|---|---|
| `owner_id` | Hoy siempre Fran. Permite sumar usuarios sin rehacer tablas |
| `rev` | Número que crece con cada cambio. Con él, cada dispositivo pide solo lo que le falta |
| `deleted_at` | Marca de borrado, para que lo borrado en un dispositivo se borre en los demás |

La estructura se versiona con migraciones SQL en `db/migrations/`.

### Sincronización
- Cada cambio local se anota, en la misma operación, en una lista de pendientes. Así no puede quedar un dato guardado sin anotar.
- Un solo endpoint, `POST /api/sync`: el dispositivo manda sus pendientes y el último `rev` que vio, y recibe lo que cambió desde entonces.
- Los registros ya tienen identificador único generado en el dispositivo, así que reintentar no duplica.
- El servidor procesa un pedido de sincronización por vez, para que ningún cambio quede salteado.
- **Cuándo:** al abrir la app, al volver a ella, al recuperar la señal, unos segundos después de cada cambio y al terminar una sesión. En iPhone una app web no puede sincronizar cerrada.
- **Si el mismo registro cambió en dos lados,** gana el cambio más nuevo.
- **Dos rutinas activas:** queda la última que se activó.
- **Dos sesiones abiertas:** queda la más nueva. La otra se cierra con la hora de su última serie, o se descarta si no tiene ninguna.
- **Restaurar un respaldo** cuenta como un cambio nuevo y llega a los demás dispositivos. Se avisa antes de confirmar.
- **Primera vez:** lo que ya está en el teléfono se sube entero.
- La sincronización nunca bloquea una pantalla. Si falla, reintenta con espera creciente.

### En pantalla
- En Mis rutinas, sección **"Nube"**: conectar este dispositivo, estado ("Todo guardado hace 2 minutos", "3 cambios sin subir", "Sin conexión") y "Sincronizar ahora".
- En Inicio, un aviso solo si hay cambios sin subir hace más de un día.
- Sin conectar, la app funciona como hoy.
- El respaldo en archivo se mantiene. El recordatorio semanal se apaga en los dispositivos conectados.

### Acceso
- El código es largo y aleatorio, lo genera un comando y se guarda en Vercel.
- Al ingresarlo, el servidor deja una cookie firmada que JavaScript no puede leer. Se renueva con el uso.
- Todos los endpoints la exigen. Sin ella, responden 401 y la app pide el código sin perder nada local.
- Para desconectar todos los dispositivos se cambia la clave de firma.
- El service worker nunca guarda respuestas de `/api/`.

### Secretos
`DATABASE_URL`, `APP_ACCESS_CODE`, `COOKIE_SECRET` y `ANTHROPIC_API_KEY` viven en las variables de entorno de Vercel y, para probar local, en un `.env.local` que git ignora. Los carga Fran; nunca van por el chat ni al código.

### Entornos
Neon permite ramas de la base: una **de desarrollo** para probar local y en los links de prueba, y la **principal** para la app real.

## 5. Etapa 3: dibujos con IA

### Recorrido
1. Al importar una rutina, la vista previa dice cuántos ejercicios no tienen croquis y cuánto costaría aproximadamente hacerlos, con la opción "Generar los que faltan" activada.
2. Fran guarda la rutina. No espera: los dibujos se generan de a dos y van apareciendo.
3. Un croquis generado muestra **"Hecho con IA, sin revisar"** con dos botones: **"Está bien"** y **"Rehacer"**, que acepta un comentario ("la barra va más abajo").
4. Los aprobados quedan en Neon y se guardan en cada dispositivo para verlos sin señal.

Orden de búsqueda: catálogo de la app → dibujos guardados → generar.

### Generación
- `POST /api/figures` recibe el nombre, la nota y las alternativas; genera **un** dibujo por pedido.
- Claude recibe las reglas de la figura, ejemplos del catálogo hecho a mano y las condiciones cargadas por la persona. Devuelve datos con formato obligado: posiciones, implementos, zona a cuidar y cuidados. No genera imágenes ni código.
- El servidor valida el formato. La app valida la geometría con las mismas pruebas del catálogo (miembros que no se estiran, nada bajo el piso, nada fuera del cuadro). Si falla, se reintenta una vez con los errores; si vuelve a fallar, el ejercicio queda sin dibujo y se avisa.
- Antes de generar se busca si ya existe uno con el mismo nombre, para no pagar dos veces.

### Costo
- **Estimado:** 10 a 20 centavos de dólar por dibujo con Opus 5.6; hasta el doble con reintento. Se mide en la prueba previa.
- Se guarda el costo real de cada generación, y Mis rutinas muestra el total del mes.
- **Dos límites:** uno en el servidor (60 dibujos por mes) y otro en la Consola de Anthropic, con un espacio propio para esta app y tope de 10 dólares por mes.
- Hace falta saldo o créditos de API.

### Seguridad de los cuidados
Los cuidados generados no reemplazan a los de la rutina: la nota de Fran se muestra siempre. La IA no puede dar cargas, diagnósticos ni indicaciones médicas. Todo dibujo sin revisar lo dice a la vista.

### Tablas
- `figures`: clave del ejercicio, datos del dibujo, estado (sin revisar, aprobado), versión y comentario. Se sincroniza igual que el resto.
- `ai_generations`: modelo, tokens, costo, resultado y motivo de falla.

## 6. Errores

| Situación | Qué pasa |
|---|---|
| Sin señal, Neon caído o servidor caído | La app sigue igual; los cambios esperan |
| Código incorrecto o vencido | Pide el código de nuevo; lo local no se toca |
| Un registro que el servidor rechaza | Se aparta y se avisa; los demás se sincronizan |
| Versión vieja de la app | El servidor lo informa y la app pide actualizarse antes de sincronizar |
| Sin créditos o límite alcanzado | "Se terminó el presupuesto de dibujos de este mes"; se puede entrenar igual |
| Claude rechaza o responde mal | Un reintento; si falla, queda sin dibujo |

## 7. Pruebas

- **Sincronización:** dos dispositivos simulados que cambian lo mismo, borran, reintentan, pierden la señal a mitad de un envío y restauran un respaldo. Al final, los dos tienen lo mismo.
- **Servidor (pytest):** acceso, validación, orden de `rev` y migraciones, contra la rama de desarrollo de Neon.
- **Recorrido completo:** sesión sin señal en un navegador, reconexión, y la misma sesión en otro navegador.
- **Calidad de la IA:** los croquis hechos a mano sirven de examen. Se generan 10 ejercicios conocidos con cada modelo, se comparan lado a lado, y Fran elige modelo con la calidad y el costo reales a la vista.

## 8. Orden de construcción

**Etapa 2**
1. Servidor en Python funcionando local contra Neon, con acceso y migraciones.
2. Lista de pendientes y sincronización.
3. Sección "Nube" y avisos.
4. Publicar en Vercel e instalar en el iPhone. Es la primera vez que la app sale de la Mac.

**Etapa 3**
1. Prueba previa: 10 dibujos por modelo, para confirmar calidad, costo y que el formato obligado aguanta la estructura de la figura.
2. Endpoint de generación, límites y registro de costos.
3. Importación, revisión y "Rehacer".

**Para que Fran practique:** el pedido a Claude, los ejemplos y el examen de calidad (etapa 3, pasos 1 y 2) son Python de AI engineer. La propuesta es que los escriba él con acompañamiento. Si prefiere no hacerlo, los escribe quien ejecute el plan.

## 9. Lo que tiene que hacer Fran
- Crear una cuenta y un proyecto en Neon.
- Cuenta de GitHub y de Vercel, para publicar.
- Para la etapa 3: cargar saldo, crear el espacio de esta app con su tope y crear la API key.

## 10. Riesgos

| Riesgo | Mitigación |
|---|---|
| Un error de sincronización pisa datos buenos | Respaldo automático en el dispositivo antes de la primera sincronización; borrado con marca y no real; pruebas con dos dispositivos |
| Un dibujo enseña mal una postura | Estado "sin revisar", validación de geometría y la nota de Fran siempre visible |
| Alguien encuentra el link | Sin el código no hay acceso a datos ni a la IA |
| Se filtra la API key | Solo vive en el servidor, con tope de gasto propio y se puede anular |
| El plan gratis de Neon cambia o se llena | 1 GB sobra para texto de entrenamientos; es Postgres común y se puede mudar |

## 11. Fuera de alcance
Varios usuarios, rutinas generadas por IA, suplementos y sincronización con la app cerrada.
