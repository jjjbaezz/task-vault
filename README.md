# Task Vault Local

App web local construida con **React + TypeScript + Tailwind CSS + Lucide + Recharts** sobre un servidor local Node.js sin servicios externos. Permite gestionar tareas operativas, bóveda diaria (enlaces, accesos, pasos, comandos con placeholders y notas), historias de Jira por sprint y un **dashboard interactivo de métricas y desempeño**.

## Requisitos

- Node.js 18+ (probado en Node 22 y 24).

## Compilar y arrancar

```bash
npm --prefix client ci   # solo la primera vez (o tras cambiar de sistema operativo)
npm run build
node server.js
```

La app queda en `http://127.0.0.1:4545` y se abre sola en el navegador (`NO_OPEN=1` lo evita).

Atajos de doble clic:
- **Windows:** `start.cmd` (instala dependencias y compila si hace falta).
- **macOS:** `start.command`.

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

## Configuración

La pantalla **Configuración** (barra lateral, icono de engranaje o `Ctrl+K` → "Abrir configuración") permite:

- **Conexión con Jira:** URL, correo, tablero y token, con botón para probar la conexión. Se guarda en
  `.env.local`; el token nunca se envía al navegador ni entra en respaldos o exportaciones.
- **Columnas del tablero:** asignar cada columna a una etapa (Por hacer, En desarrollo, Bloqueado,
  QA / revisión, Hecho). Las métricas usan esto para tiempos por etapa, cycle time y devoluciones.
- **Métricas:** cuántos sprints cerrados analizar y minutos de caché.
- **General:** vista que se abre al iniciar.
- **Respaldos:** cuántos conservar y cada cuántos cambios crear uno.

Todo excepto la conexión con Jira se guarda en `data.json` (clave `settings`).

## Conexión con Jira (opcional)

Para habilitar **Sprint (Jira)** y **Métricas**, configúrala desde la pantalla de Configuración, o define estas variables en `.env.local` o en tu entorno:

```bash
JIRA_BASE_URL="https://tu-dominio.atlassian.net" \
JIRA_EMAIL="tu-email@empresa.com" \
JIRA_API_TOKEN="tu-api-token" \
JIRA_BOARD_ID="123" \
node server.js
```

Endpoints expuestos:
- `GET /api/jira/sprints` (sprints del tablero para filtrar por nombre)
- `GET /api/jira/sprint[?sprintId=ID]` (sprint activo o específico + historias + Story Points)
- `GET /api/jira/issue/:key` (detalle completo de historia)
- `GET /api/jira/metrics[?refresh=1]` (métricas de sprint activo + velocidad histórica personal y de equipo)
- `GET /api/jira/board-columns` (columnas del tablero con su etapa asignada y la automática)
- `GET|PUT /api/settings` · `PUT /api/settings/jira` · `POST /api/settings/jira/test`

## Seguridad implementada

- El servidor solo escucha en `127.0.0.1`.
- Validación de `Host` y `Origin`.
- Sin CDNs ni telemetría; el bundle se compila y sirve localmente desde `client/dist/`.
- Escritura atómica de `data.json` (`tmp` + `rename`).

