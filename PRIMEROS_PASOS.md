# Primeros pasos con Task Vault Local

Guía para instalar y configurar la app desde cero. No necesitas saber programar: son unos 10 minutos,
la mayor parte esperando a que se instale sola la primera vez.

La app corre **solo en tu computadora**. Tus tareas, tus recursos y tu conexión con Jira no salen de tu equipo.

---

## 1. Antes de empezar

Ten a mano:

- **La carpeta de la app**, que te pasa un compañero. Debe venir *limpia*: sin carpeta `data` con datos y
  sin archivo `.env.local` (ver [Compartir la app](#compartir-la-app-con-otra-persona)).
- **Tu correo del trabajo** con el que entras a Jira.
- **La dirección de tu Jira**, por ejemplo `https://tu-empresa.atlassian.net`.
- **El nombre de tu tablero o la clave de tu proyecto** (p. ej. "Sprinting" o `ABC`), para buscarlo.

## 2. Instalar Node.js (una sola vez)

La app necesita Node.js para funcionar.

1. Entra a <https://nodejs.org> y descarga la versión **LTS**.
2. Instálala con las opciones por defecto (Siguiente, Siguiente, Finalizar).

> En equipos administrados por la empresa puede que necesites pedirlo a TI o instalarlo desde el
> portal de software de la empresa.

## 3. Abrir la app

### En Windows

1. Abre la carpeta de la app.
2. Doble clic en **`start.cmd`**.
3. Se abre una ventana negra. **La primera vez tarda unos minutos**: instala lo necesario y prepara la
   interfaz. Las siguientes veces abre en segundos.
4. El navegador se abre solo en `http://127.0.0.1:4545`.

**No cierres la ventana negra** mientras uses la app: es la app funcionando. Para apagarla, ciérrala.

### En Mac

1. Abre la carpeta de la app.
2. Doble clic en **`start.command`**. Se abre la Terminal; la primera vez tarda unos minutos.
3. El navegador se abre solo en `http://127.0.0.1:4545`.

**Si la Mac dice que no puede abrirlo** porque es "de un desarrollador no identificado" (pasa con
archivos recibidos en .zip o descargados):

1. Ve a **Configuración del Sistema → Privacidad y seguridad**.
2. Baja hasta el mensaje sobre `start.command` y pulsa **"Abrir igualmente"**.
3. Vuelve a hacer doble clic en `start.command`.

Si aun así no abre, abre la app **Terminal** y escribe (cambia la ruta por la de tu carpeta):

```bash
cd ~/Downloads/TaskVault
xattr -dr com.apple.quarantine .
chmod +x start.command
./start.command
```

No cierres la ventana de Terminal mientras uses la app. Para apagarla, ciérrala.

## 4. Conectar Jira

Sin Jira la app ya sirve para tus tareas y recursos. Para ver tu sprint, Mi día completo y Métricas, conéctala:

### 4.1 Crear tu token de API

El token es una clave que le permite a la app leer Jira en tu nombre. Es personal: no lo compartas.

1. Entra a <https://id.atlassian.com/manage-profile/security/api-tokens>.
2. Pulsa **Crear token de API**, ponle un nombre (por ejemplo "Task Vault") y una fecha de vencimiento.
3. **Cópialo en ese momento**: Atlassian no te lo vuelve a mostrar. Si lo pierdes, crea otro.

### 4.2 Llenar la conexión

En la app abre **Configuración** (al final de la barra lateral, o el engranaje de arriba) → **Conexión con Jira**.

| Campo | Qué poner |
|---|---|
| **URL de Jira** | La dirección de tu Jira, p. ej. `https://tu-empresa.atlassian.net` |
| **Correo** | Tu correo del trabajo |
| **Token de API** | El token que acabas de copiar |

Pulsa **Probar conexión**. Si sale bien, pulsa **Guardar conexión**.

### 4.3 Elegir tu tablero

Justo debajo, en **Tableros**, escribe parte del nombre del tablero, la clave del proyecto o su ID y pulsa
**Agregar** en el tuyo. El primero que agregas queda activo.

- Solo se pueden agregar tableros **con sprints** (Scrum). Los Kanban aparecen pero no se pueden elegir.
- **¿Trabajas en varios equipos?** Agrega todos tus tableros. Para cambiar de uno a otro usa el selector
  que aparece en la barra lateral, bajo **Sprint (Jira)**.

### 4.4 Revisar las columnas del tablero

En **Configuración → Columnas de «tu tablero»** verás cada columna del tablero activo con la etapa que la
app le asignó: *Por hacer, En desarrollo, Bloqueado, QA / revisión* o *Hecho*. Cada tablero guarda las suyas.

Revisa que cada una tenga sentido. Si tu equipo usa nombres propios (por ejemplo "Pruebas", "UAT",
"Listo"), la app puede no reconocerlos: corrígelos a mano. **Las métricas dependen de esto.**

## 5. Listo: qué hay en la app

- **Mi día**: lo que tienes que mirar hoy (historias devueltas, bloqueadas o estancadas, tus tareas y
  accesos rápidos).
- **Mis tareas**: tus tareas propias, fuera de Jira (Hoy, Atrasadas, Prioridad…).
- **Sprint (Jira)**: las historias del sprint, con filtros por persona, uno o varios tipos y estado.
- **Métricas**: avance, velocidad, calidad y tiempos del sprint. El icono ⓘ explica cada una.
- **Recursos**: enlaces, pasos, comandos y notas que usas a diario. Crea uno desde su categoría con la
  fila rápida al inicio de la lista; en Favoritos se marca automáticamente como favorito.
- **Buscar cualquier cosa**: `Ctrl+K` (Windows) o `Cmd+K` (Mac).

## 6. Pasar tus datos de otra instalación (opcional)

Si ya usabas la app en otra computadora:

1. En la instalación vieja: **Configuración → Exportar e importar → Descargar respaldo**.
2. En la nueva: **Configuración → Exportar e importar → Elegir archivo…** y selecciona ese archivo.

Importar **reemplaza** lo que haya en la nueva (antes guarda una copia automática). El token de Jira
**no** viaja en el respaldo: vuelve a ponerlo en la conexión con Jira.

> El archivo de respaldo contiene tus recursos sin cifrar. Guárdalo en un lugar seguro.

## Problemas comunes

| Pasa esto | Haz esto |
|---|---|
| "Node.js no está instalado" | Instala Node.js (paso 2) y vuelve a abrir la app. |
| La ventana se cierra sola al instante y se abre el navegador | Normal: la app ya estaba abierta en otra ventana y solo te lleva a ella. |
| La página dice **"Falta compilar la interfaz"** | Cierra la app y vuelve a abrir `start.cmd` / `start.command`. |
| **Probar conexión** falla con credenciales | Revisa el correo y vuelve a pegar el token; si sigue fallando, crea un token nuevo. |
| No encuentro mi tablero al buscar | Prueba con otra parte del nombre, la clave del proyecto o el ID (el número después de `/boards/` en la URL del tablero). Si no aparece, tu usuario no tiene acceso a él en Jira. |
| Las métricas se ven raras o todo sale "Por hacer" | Revisa las **columnas del tablero** (paso 4.4). |

## Compartir la app con otra persona

**Nunca compartas tu propia carpeta de la app tal como está.** Dentro están:

- `.env.local`: tu token de Jira.
- `data/`: tus tareas, tus recursos y tus respaldos.

Comparte solo una copia limpia, sin esos dos, o el repositorio del proyecto si lo hay.
