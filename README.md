# Task Vault Local

App web local construida con **React + TypeScript + Tailwind CSS + Lucide + Recharts** sobre un servidor local Node.js sin servicios externos. Permite gestionar tareas operativas, bóveda diaria (enlaces, accesos, pasos, comandos con placeholders y notas), historias de Jira por sprint y un **dashboard interactivo de métricas y desempeño**.

## Requisitos

- Node.js 18+ (probado en Node 24).

## Compilar y arrancar

```bash
npm run build
node server.js
```

La app queda en `http://127.0.0.1:4545`.

En macOS también puedes usar doble clic en [start.command](/Users/u48738/Desktop/AI TOOLS/Proyecto N/start.command).
Si existe [`.env.local`](</Users/u48738/Desktop/AI TOOLS/Proyecto N/.env.local>), `start.command` y `server.js` lo cargan automáticamente antes de iniciar.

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

## Conexión con Jira (opcional)

Para habilitar **Sprint (Jira)** y **Métricas**, define estas variables en [`.env.local`](</Users/u48738/Desktop/AI TOOLS/Proyecto N/.env.local>) o en tu entorno:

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

## Seguridad implementada

- El servidor solo escucha en `127.0.0.1`.
- Validación de `Host` y `Origin`.
- Sin CDNs ni telemetría; el bundle se compila y sirve localmente desde `client/dist/`.
- Escritura atómica de `data.json` (`tmp` + `rename`).

