# Task Vault Local

App web local construida con **React + TypeScript + Tailwind CSS + Lucide + Recharts** sobre un servidor local Node.js sin servicios externos. Permite gestionar tus tareas, recursos de uso diario (enlaces, pasos, comandos con placeholders y notas), historias de Jira por sprint y un **dashboard interactivo de métricas y desempeño**.

## Requisitos

- Node.js 18+ (probado en Node 22 y 24).

## Compilar y arrancar

```bash
npm --prefix client ci   # solo la primera vez (o tras cambiar de sistema operativo)
npm run build
node server.js
```

La app queda en `http://127.0.0.1:4545` y se abre sola en el navegador (`NO_OPEN=1` lo evita).

En Recursos, el icono de enlace de cada tarjeta abre directamente su dirección. Los enlaces `smb://`
dependen de que el navegador y el sistema permitan abrirlos con una aplicación externa.

Atajos de doble clic:
- **Windows:** `start.cmd` (instala dependencias y compila si hace falta).
- **macOS:** `start.command` (también instala dependencias y compila si hace falta).

### Primera vez en Mac

1. Instala Node.js LTS desde https://nodejs.org (o `brew install node`). En equipos administrados por la
   empresa puede requerir solicitarlo a TI.
2. Doble clic en `start.command`. Si macOS lo bloquea por ser "de un desarrollador no identificado"
   (pasa con archivos descargados o recibidos en .zip): **Configuración del Sistema → Privacidad y
   seguridad → "Abrir igualmente"**, y vuelve a hacer doble clic. Alternativa desde Terminal:
   ```bash
   cd /ruta/a/la/carpeta
   xattr -dr com.apple.quarantine .   # quita el bloqueo de archivo descargado
   chmod +x start.command             # por si el .zip perdió el permiso de ejecución
   ./start.command
   ```

> Si copias el proyecto entre Mac y Windows, borra `client/node_modules` y vuelve a ejecutar
> `npm --prefix client ci`: los ejecutables de `node_modules/.bin` son distintos en cada sistema.

## Datos y respaldos

- Datos vivos: `data/data.json`
- Respaldos automáticos: `data/backups/`
- Directorio configurable:

```bash
DATA_DIR="/ruta/a/mi/carpeta" node server.js
```

## Pruebas

```bash
npm test
```

## Mi día

Pantalla de inicio (atajo `H`) que reúne lo del día:

- **Necesita tu atención:** historias tuyas devueltas de QA en este sprint, bloqueadas o sin moverse
  en desarrollo/QA más de N días (configurable), y tus tareas atrasadas.
- **Hoy:** tareas atrasadas, de hoy, urgentes sin fecha y en curso.
- **Mi sprint:** avance en Story Points, historias por etapa y tus historias abiertas.
- **Accesos rápidos:** favoritos y lo más usado de Recursos.
- **Standup:** "Ayer / Hoy / Bloqueos" armado con tus tareas cerradas y tus propios movimientos en Jira
  desde el día hábil anterior (el lunes mira desde el viernes). Botón para copiarlo.

Al tocar una tarea o historia se abre su detalle en un panel lateral sin salir de la pantalla.

## Notificaciones y recordatorios

La campanita de la barra superior guarda los últimos 200 avisos (sin leer, posponer, borrar). Qué avisa:

- **Jira:** una historia tuya devuelta de QA/Hecho a desarrollo, y comentarios nuevos de otras personas
  en tus historias (indica si te mencionan). El servidor revisa Jira cada N minutos (configurable) con
  una sola búsqueda; la primera vez solo fija el punto de partida y no avisa de lo anterior.
- **Tareas por vencer:** a la hora elegida, un aviso por tarea pendiente que vence hoy o en los próximos
  N días, y uno diario por cada tarea atrasada.
- **Recordatorios propios:** una vez o repetidos (todos los días, lunes a viernes o días concretos).
  Suenan aunque sea horario de silencio. Si el equipo estaba apagado y pasaron más de 2 h, no se avisa.

Cómo llegan:

- **Con la app abierta:** aviso dentro de la app si la pestaña está al frente, o notificación del
  navegador si está en segundo plano (hay que permitirla una vez; al hacer clic abre la historia o tarea).
- **Sin la app abierta:** notificación del sistema. En Windows se usa PowerShell (viene con el sistema) y
  al hacer clic se abre la app; en macOS, `osascript` (el clic no abre la app, el aviso queda en la
  campanita); en Linux, `notify-send`. Más de 3 avisos a la vez se agrupan en uno.
- **Horario de silencio:** los avisos de Jira y tareas de ese horario quedan en la campanita sin sonar.

**Iniciar con el sistema** (Configuración → Notificaciones) arranca el servidor sin ventana al iniciar
sesión, para que los avisos lleguen sin abrir la app: en Windows crea `Task Vault Local.vbs` en la
carpeta Inicio del usuario; en macOS, `~/Library/LaunchAgents/com.taskvault.local.plist` (efectivo
desde el próximo inicio de sesión). Si ya hay un servidor corriendo, `start.cmd` / `node server.js`
solo abre la app.

Los avisos y el estado del vigilante se guardan aparte en `data/notifications.json` (no entra en
respaldos ni exportaciones); los recordatorios sí van en `data.json`.

- `GET /api/notifications` · `GET /api/notifications/stream` (SSE) · `GET /api/notifications/status`
- `POST /api/notifications/:id/read` · `POST /api/notifications/:id/snooze` · `POST /api/notifications/read-all`
- `DELETE /api/notifications` · `POST /api/notifications/test`
- `GET|POST /api/reminders` · `PUT|DELETE /api/reminders/:id`
- `GET|PUT /api/system/autostart`

## Configuración

La pantalla **Configuración** (barra lateral, icono de engranaje o `Ctrl+K` → "Abrir configuración") permite:

- **Conexión con Jira:** URL, correo y token, con botón para probar la conexión. Se guarda en
  `.env.local`; el token nunca se envía al navegador ni entra en respaldos o exportaciones.
- **Tableros:** buscar tableros por nombre, clave de proyecto o ID y guardar varios (hasta 20). Uno está
  activo a la vez (Sprint, Métricas y Mi día usan ese); se cambia aquí o con el selector de la barra lateral.
  Los kanban no se pueden elegir porque no tienen sprints.
- **Columnas del tablero:** asignar cada columna del tablero activo a una etapa (Por hacer, En desarrollo,
  Bloqueado, QA / revisión, Hecho); cada tablero guarda las suyas. Las métricas usan esto para tiempos por
  etapa, cycle time y devoluciones.
- **Métricas:** cuántos sprints cerrados analizar y minutos de caché.
- **General:** vista que se abre al iniciar (por defecto, Mi día).
- **Mi día:** días sin moverse para marcar una historia como estancada.
- **Notificaciones:** qué avisa, cada cuánto revisa Jira, hora del aviso de tareas, horario de silencio,
  notificación del sistema, pruebas e iniciar con el sistema.
- **Recordatorios:** crear, editar, pausar y eliminar recordatorios propios.
- **Respaldos:** cuántos conservar y cada cuántos cambios crear uno.

Todo excepto la conexión con Jira se guarda en `data.json` (clave `settings`; los tableros en `settings.jira`).

## Conexión con Jira (opcional)

Para habilitar **Sprint (Jira)** y **Métricas**, configúrala desde la pantalla de Configuración, o define estas variables en `.env.local` o en tu entorno:

```bash
JIRA_BASE_URL="https://tu-dominio.atlassian.net" \
JIRA_EMAIL="tu-email@empresa.com" \
JIRA_API_TOKEN="tu-api-token" \
node server.js
```

El tablero se elige después en Configuración → Tableros. `JIRA_BOARD_ID` solo se lee para migrar
instalaciones anteriores (pasa a ser el primer tablero guardado) y se elimina al guardar la conexión.

Endpoints expuestos:
- `GET /api/jira/sprints` (sprints del tablero para filtrar por nombre)
- `GET /api/jira/sprint[?sprintId=ID]` (sprint activo o específico + historias + Story Points)
- `GET /api/jira/issue/:key` (detalle completo de historia)
- `GET /api/jira/metrics[?refresh=1]` (métricas de sprint activo + velocidad histórica personal y de equipo)
- `GET /api/jira/boards?query=` (buscar tableros accesibles por nombre, clave de proyecto o ID)
- `GET /api/jira/board-columns` (columnas del tablero activo con su etapa asignada y la automática)
- `GET /api/my-day[?refresh=1]` (alertas, avance del sprint y standup; funciona sin Jira con solo tareas locales)
- `GET|PUT /api/settings` · `PUT /api/settings/jira` · `POST /api/settings/jira/test`

## Seguridad implementada

- El servidor solo escucha en `127.0.0.1`.
- Validación de `Host` y `Origin`.
- Sin CDNs ni telemetría; el bundle se compila y sirve localmente desde `client/dist/`.
- Escritura atómica de `data.json` (`tmp` + `rename`).

