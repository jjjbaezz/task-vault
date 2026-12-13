const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");

const DISPLAY_NAME = "WorkDeck";
// Mantiene el nombre del archivo de inicio automático existente para no duplicar entradas previas.
const APP_NAME = "Task Vault Local";
const MAC_LABEL = "com.taskvault.local";

// ---------- Notificación nativa ----------

// Toast de Windows usando la identidad de PowerShell (viene con Windows, no requiere instalar nada).
// Título, texto y enlace llegan por variables de entorno: nunca se interpolan en el script.
const WINDOWS_TOAST_SCRIPT = `
$ErrorActionPreference = 'Stop'
[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null
[Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom, ContentType = WindowsRuntime] | Out-Null
function Esc([string]$s) { [System.Security.SecurityElement]::Escape($s) }
$launch = ''
if ($env:TV_URL) { $launch = ' activationType="protocol" launch="' + (Esc $env:TV_URL) + '"' }
$xml = '<toast' + $launch + '><visual><binding template="ToastGeneric">' +
  '<text>' + (Esc $env:TV_TITLE) + '</text>' +
  '<text>' + (Esc $env:TV_BODY) + '</text>' +
  '<text placement="attribution">' + (Esc $env:TV_APP) + '</text>' +
  '</binding></visual></toast>'
$doc = New-Object Windows.Data.Xml.Dom.XmlDocument
$doc.LoadXml($xml)
$toast = New-Object Windows.UI.Notifications.ToastNotification $doc
$appId = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe'
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($appId).Show($toast)
`;

// Ejecuta un programa sin shell y con la entrada estándar cerrada
// (PowerShell se queda esperando si la entrada queda abierta).
function run(file, args, options = {}) {
  return new Promise((resolve) => {
    let stderr = "";
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };
    let child;
    try {
      child = spawn(file, args, { stdio: ["ignore", "ignore", "pipe"], windowsHide: true, ...options });
    } catch (error) {
      return finish({ ok: false, error: error.message });
    }
    const timer = setTimeout(() => {
      child.kill();
      finish({ ok: false, error: "Tiempo de espera agotado" });
    }, 20000);
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("error", (error) => finish({ ok: false, error: error.message }));
    child.on("close", (code) => {
      // PowerShell escribe avisos de progreso (CLIXML) en stderr aunque todo vaya bien: solo cuenta el código.
      finish(code === 0 ? { ok: true } : { ok: false, error: stderr.trim().slice(0, 300) || `Código ${code}` });
    });
  });
}

function nativeNotificationsSupported(platform = process.platform) {
  return platform === "win32" || platform === "darwin" || platform === "linux";
}

/**
 * Muestra una notificación del sistema. En Windows, al hacer clic se abre `url`;
 * en macOS (osascript) el clic no abre la app: el aviso queda igualmente en la campanita.
 */
async function sendNativeNotification({ title, body = "", url = null }, platform = process.platform) {
  const cleanTitle = String(title || DISPLAY_NAME).slice(0, 200);
  const cleanBody = String(body || "").slice(0, 400);

  if (platform === "win32") {
    const encoded = Buffer.from(WINDOWS_TOAST_SCRIPT, "utf16le").toString("base64");
    return run(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encoded],
      { env: { ...process.env, TV_TITLE: cleanTitle, TV_BODY: cleanBody, TV_URL: url || "", TV_APP: DISPLAY_NAME } }
    );
  }
  if (platform === "darwin") {
    // Los textos van como argumentos de AppleScript (argv), no dentro del código.
    return run("osascript", [
      "-e",
      "on run argv",
      "-e",
      "display notification (item 2 of argv) with title (item 1 of argv) subtitle (item 3 of argv)",
      "-e",
      "end run",
      cleanTitle,
      cleanBody,
      DISPLAY_NAME
    ]);
  }
  if (platform === "linux") {
    return run("notify-send", ["--app-name", DISPLAY_NAME, cleanTitle, cleanBody]);
  }
  return { ok: false, error: "Sistema no soportado" };
}

// ---------- Iniciar con el sistema ----------

function xmlEscape(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function vbsString(value) {
  return `"${String(value).replace(/"/g, '""')}"`;
}

function autostartPath({ platform = process.platform, home = os.homedir(), appData = process.env.APPDATA } = {}) {
  if (platform === "win32") {
    const base = appData || path.join(home, "AppData", "Roaming");
    return path.join(base, "Microsoft", "Windows", "Start Menu", "Programs", "Startup", `${APP_NAME}.vbs`);
  }
  if (platform === "darwin") {
    return path.join(home, "Library", "LaunchAgents", `${MAC_LABEL}.plist`);
  }
  if (platform === "linux") {
    return path.join(home, ".config", "autostart", "task-vault-local.desktop");
  }
  return null;
}

/** Contenido del lanzador para cada sistema: arranca `node server.js` sin ventana y sin abrir el navegador. */
function autostartContent({ platform = process.platform, nodePath, serverPath, cwd, logPath }) {
  if (platform === "win32") {
    return [
      `' Generado por ${APP_NAME}: inicia el servidor sin ventana al entrar a Windows.`,
      `' Para desactivarlo, usa Configuración > Notificaciones en la app o borra este archivo.`,
      `Set shell = CreateObject("WScript.Shell")`,
      `shell.CurrentDirectory = ${vbsString(cwd)}`,
      `shell.Environment("PROCESS")("NO_OPEN") = "1"`,
      `shell.Run ${vbsString(`"${nodePath}" "${serverPath}"`)}, 0, False`,
      ""
    ].join("\r\n");
  }
  if (platform === "darwin") {
    return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${MAC_LABEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${xmlEscape(nodePath)}</string>
    <string>${xmlEscape(serverPath)}</string>
  </array>
  <key>WorkingDirectory</key><string>${xmlEscape(cwd)}</string>
  <key>EnvironmentVariables</key>
  <dict><key>NO_OPEN</key><string>1</string></dict>
  <key>RunAtLoad</key><true/>
  <key>StandardOutPath</key><string>${xmlEscape(logPath)}</string>
  <key>StandardErrorPath</key><string>${xmlEscape(logPath)}</string>
</dict>
</plist>
`;
  }
  if (platform === "linux") {
    return [
      "[Desktop Entry]",
      "Type=Application",
      `Name=${APP_NAME}`,
      `Exec=env NO_OPEN=1 "${nodePath}" "${serverPath}"`,
      `Path=${cwd}`,
      "X-GNOME-Autostart-enabled=true",
      ""
    ].join("\n");
  }
  return null;
}

async function getAutostart(options = {}) {
  const target = autostartPath(options);
  if (!target) return { supported: false, enabled: false, platform: options.platform || process.platform };
  try {
    await fs.access(target);
    return { supported: true, enabled: true, platform: options.platform || process.platform, path: target };
  } catch {
    return { supported: true, enabled: false, platform: options.platform || process.platform, path: target };
  }
}

async function setAutostart(enabled, { nodePath, serverPath, cwd, logPath, ...options }) {
  const target = autostartPath(options);
  if (!target) throw new Error("Iniciar con el sistema no está disponible en este sistema operativo");
  if (enabled) {
    await fs.mkdir(path.dirname(target), { recursive: true });
    const content = autostartContent({ platform: options.platform, nodePath, serverPath, cwd, logPath });
    await fs.writeFile(target, content, "utf8");
  } else {
    await fs.rm(target, { force: true });
  }
  return getAutostart(options);
}

module.exports = {
  APP_NAME,
  autostartContent,
  autostartPath,
  getAutostart,
  nativeNotificationsSupported,
  sendNativeNotification,
  setAutostart
};
