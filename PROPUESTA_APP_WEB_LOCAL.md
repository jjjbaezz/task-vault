# Propuesta: App web local de Tareas + Bóveda (datos en archivo)

> Especificación para construir (por mí o por un agente de IA) una herramienta personal, simple y local que reemplace mi Notion de trabajo.

## 1. Contexto y objetivo

Mi Notion fue bloqueado y ahí llevaba mi to-do y mis notas operativas. Necesito algo **propio, local y sin dependencias de servicios externos**, cuyos datos vivan en **un archivo que yo pueda respaldar**.

Dos módulos en una sola app:

1. **Tareas**: gestionar pendientes por **prioridad** y **fecha**.
2. **Bóveda**: guardar lo que uso a diario: **enlaces, accesos (referencias), pasos a paso, comandos y notas**.

Principio rector: **abrir, encontrar o anotar algo en menos de 5 segundos.**

## 2. Principios de diseño

- **Simple ante todo**: pocas piezas, fácil de entender y modificar.
- **Cero dependencias** en el servidor (solo librería estándar) y **sin build** en el frontend.
- **Local**: escucha solo en `127.0.0.1`. Nada sale de mi máquina, sin telemetría ni CDNs.
- **Mis datos, mi archivo**: formato abierto y legible, con respaldos automáticos.

## 3. Arquitectura

```
Navegador (HTML + CSS + JS vanilla)
        │  fetch /api/...
        ▼
Servidor local (Node.js, sin dependencias, 127.0.0.1:4545)
        │  lectura/escritura atómica
        ▼
data/data.json   (+ data/backups/data-YYYYMMDD-HHmm.json)
```

### Estructura de carpetas

```
proyecto/
├── server.js            # servidor HTTP + API + persistencia
├── public/
│   ├── index.html
│   ├── app.js
│   └── styles.css
├── data/
│   ├── data.json        # datos vivos (ignorar en git)
│   └── backups/         # respaldos automáticos
├── start.command        # doble clic en macOS para arrancar y abrir el navegador
└── README.md
```

### Decisiones técnicas
- **Servidor**: Node.js (módulos `http`, `fs`, `path`, `crypto`). Alternativa equivalente: Python 3 con `http.server`.
- **Persistencia**: un único `data.json`. Escritura **atómica** (escribir a `data.json.tmp` y `rename`). Con el volumen esperado (miles de elementos) es más que suficiente; si creciera, migrar a SQLite.
- **Respaldos**: copia con fecha al arrancar y cada N cambios; conservar los últimos 30.
- **Frontend**: JS vanilla con módulos ES. Sin frameworks. El estado se carga desde la API y se guarda con cambios pequeños (debounce).
- **Ubicación del archivo configurable** (`DATA_DIR`) para poder apuntarlo a una carpeta sincronizada (iCloud Drive) y tener respaldo/sync "gratis".
- **Un solo proceso escribiendo**: evita corrupción; si se abre en dos pestañas, usar `updatedAt` para detectar conflictos y avisar.

## 4. Módulo 1: Tareas

### Campos
| Campo | Tipo | Notas |
|---|---|---|
| `id` | string (uuid) | |
| `title` | texto | obligatorio |
| `notes` | texto (Markdown) | opcional |
| `priority` | enum | `urgent`, `high`, `medium`, `low` |
| `dueDate` | fecha (`YYYY-MM-DD`) | opcional |
| `status` | enum | `todo`, `doing`, `blocked`, `done` |
| `project` | texto | opcional |
| `tags` | lista de strings | compartidas con Bóveda |
| `subtasks` | lista `{id, title, done}` | |
| `links` | ids de entradas de Bóveda | tarea ↔ runbook/comando |
| `createdAt` / `updatedAt` / `completedAt` | ISO 8601 | |

### Vistas
- **Hoy**: de hoy + atrasadas + urgentes sin fecha.
- **Próximos 7 días**.
- **Atrasadas**.
- **Por prioridad** (agrupadas).
- **Por proyecto**.
- **Hechas** (archivo).

### Orden por defecto
Atrasadas primero → prioridad (urgent→low) → fecha más cercana → creación.

### Captura rápida
Campo único tipo: `Revisar PR login !alta @viernes #ventas`
- `!urgente | !alta | !media | !baja` → prioridad
- `@hoy | @mañana | @viernes | @2026-12-20` → fecha
- `#etiqueta` → etiqueta · `+proyecto` → proyecto

## 5. Módulo 2: Bóveda

### Tipos
| Tipo | Contenido | Acciones rápidas |
|---|---|---|
| **Enlace** | URL, título, entorno (dev/qa/prod), descripción | Abrir, copiar |
| **Acceso** | Sistema, URL, usuario, **referencia** de dónde está la clave, notas (VPN, 2FA) | Copiar usuario, copiar URL |
| **Paso a paso** | Título + pasos ordenados (checklist Markdown) | Modo ejecución (marcar y reiniciar) |
| **Comando** | Código, lenguaje, descripción, placeholders | Copiar, copiar con variables rellenadas |
| **Nota** | Markdown libre | — |

### Comportamiento
- **Favoritos** fijados arriba y **Recientes** por último uso.
- **Placeholders** `{{rama}}`, `{{ambiente}}` en comandos: al copiar se piden los valores.
- **Modo ejecución** en pasos a paso: checklist reiniciable.
- Bloques de código con botón **Copiar**.
- Plantillas para crear rápido cada tipo.

## 6. Seguridad

- **Servidor solo en `127.0.0.1`**; rechazar peticiones con `Host`/`Origin` distinto (evita ataques desde otras webs vía DNS rebinding/CSRF). Opcional: token aleatorio al arrancar.
- **Credenciales**: por defecto la entrada "Acceso" guarda **usuario y referencia** (ej. "clave en gestor corporativo X"), **no la contraseña**. Respetar la política de seguridad de la empresa.
- *Fase opcional*: campo secreto cifrado en `data.json` con **AES-256-GCM** (Web Crypto, clave derivada con PBKDF2/Argon2 de una contraseña maestra), oculto por defecto y con auto-limpieza del portapapeles.
- `data/` fuera de git (`.gitignore`) y sin subir a nube pública.
- Sin recursos externos: nada de CDNs, fuentes remotas ni analítica.
- Sanitizar el Markdown al renderizar (evitar inyección de HTML/JS).

## 7. API (REST simple)

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/api/data` | Estado completo |
| POST/PUT/DELETE | `/api/tasks[/:id]` | CRUD de tareas |
| POST/PUT/DELETE | `/api/vault[/:id]` | CRUD de entradas |
| GET | `/api/export` | Descarga JSON de respaldo |
| POST | `/api/import` | Restaura desde JSON (con confirmación y respaldo previo) |

Validar entradas en el servidor y devolver errores claros.

## 8. Interfaz

Layout de tres zonas:

```
┌───────────────┬─────────────────────┬──────────────────────┐
│ Sidebar       │ Lista               │ Detalle / Editor     │
│ Hoy           │ (tareas o entradas) │                      │
│ Próximos      │                     │                      │
│ Atrasadas     │                     │                      │
│ Prioridad     │                     │                      │
│ Proyectos     │                     │                      │
│ ───────────   │                     │                      │
│ Bóveda        │                     │                      │
│  Favoritos    │                     │                      │
│  Enlaces ...  │                     │                      │
│ Etiquetas     │                     │                      │
└───────────────┴─────────────────────┴──────────────────────┘
```

- Barra de captura rápida siempre visible arriba.
- **Búsqueda global** (`/` o `⌘K`) sobre título, contenido y etiquetas de tareas y Bóveda.
- Atajos: `n` nueva tarea, `v` nueva entrada, `⌘↩` completar, `c` copiar contenido principal.
- Modo claro/oscuro automático (`prefers-color-scheme`).
- Colores de prioridad: urgent rojo, high naranja, medium amarillo, low gris.
- Responsive básico (usable también desde el celular si algún día se expone en la red local).

## 9. Modelo de datos (`data.json`)

```json
{
  "version": 1,
  "tasks": [
    {
      "id": "uuid", "title": "", "notes": "", "priority": "medium",
      "dueDate": "2026-12-10", "status": "todo", "project": "",
      "tags": [], "subtasks": [], "links": [],
      "createdAt": "", "updatedAt": "", "completedAt": null
    }
  ],
  "vault": [
    {
      "id": "uuid", "type": "command", "title": "", "content": "",
      "meta": { "language": "zsh", "url": "", "username": "", "secretRef": "" },
      "tags": [], "favorite": false, "lastUsedAt": null,
      "createdAt": "", "updatedAt": ""
    }
  ]
}
```

Incluir el campo `version` para poder migrar el formato en el futuro.

## 10. Arranque

- `node server.js` → sirve en `http://127.0.0.1:4545` y abre el navegador.
- `start.command` (doble clic en macOS) hace lo mismo.
- Opcional: **LaunchAgent** de macOS para que arranque al iniciar sesión, o instalar la web como app (PWA) desde Chrome/Safari.

## 11. Migración desde Notion

- Si aún puedo exportar: **Markdown & CSV** de Notion.
- Script `import-notion.js`: cada `.md` → nota de Bóveda; cada fila CSV → tarea (mapeando título, fecha, prioridad, estado).
- Si no hay acceso: reconstruir lo crítico con plantillas.

## 12. Plan por fases

| Fase | Entregable |
|---|---|
| **1 – MVP** | Servidor + `data.json` atómico + respaldos; tareas (prioridad, fecha, estado, vistas Hoy/Atrasadas/Prioridad); Bóveda (5 tipos, copiar, favoritos); búsqueda; etiquetas; export/import |
| **2 – Productividad** | Captura rápida con parser, subtareas, placeholders en comandos, modo ejecución, vínculo tarea↔Bóveda, atajos |
| **3 – Comodidad** | Importador Notion, LaunchAgent/PWA, plantillas, carpeta iCloud para `DATA_DIR` |
| **4 – Opcional** | Secretos cifrados con contraseña maestra, recordatorios (notificaciones del navegador), recurrencia |

## 13. Criterios de aceptación del MVP

- [ ] `node server.js` levanta la app sin instalar nada (`npm install` no requerido).
- [ ] Crear una tarea con prioridad y fecha en < 10 s.
- [ ] La vista Hoy muestra atrasadas + de hoy, ordenadas por prioridad.
- [ ] Reiniciar el servidor conserva todos los datos.
- [ ] Un corte durante el guardado no corrompe `data.json` (escritura atómica).
- [ ] Se generan respaldos automáticos y se pueden restaurar con Importar.
- [ ] Crear y copiar un comando con placeholders funciona.
- [ ] La búsqueda global responde de forma instantánea con 5 000 elementos.
- [ ] El servidor no es accesible desde otra máquina.
- [ ] Funciona sin conexión a internet.

## 14. Instrucciones para el agente de IA que construya la app

1. Lee este documento completo antes de escribir código.
2. Implementa solo la **Fase 1**; consulta antes de pasar a la siguiente.
3. **Sin dependencias** (ni npm packages ni CDNs) salvo justificación explícita.
4. Escritura de datos siempre **atómica** y validada; nunca perder datos ante errores.
5. Bind exclusivo a `127.0.0.1` y validación de `Host`/`Origin`.
6. No almacenar contraseñas en texto plano ni registrarlas en logs.
7. Escribe pruebas simples (Node `node:test`) para: orden de tareas, parser de captura rápida, placeholders y escritura atómica/respaldo.
8. Entrega en incrementos pequeños y verificables, indicando cómo probar cada uno.
9. Ante ambigüedad, pregunta antes de asumir.

## 15. Preguntas abiertas

- ¿Node.js o Python como servidor? (por defecto: Node.js)
- ¿Guardar contraseñas cifradas (Fase 4) o solo referencias?
- ¿Carpeta de datos local o dentro de iCloud Drive?
- ¿Idioma de la interfaz (ES / EN)?
- ¿Hay datos de Notion que todavía se puedan exportar?
