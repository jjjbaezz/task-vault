#!/bin/bash
# Doble clic en Finder: prepara la app la primera vez y la arranca.
set -euo pipefail

cd "$(dirname "$0")"

# Finder no siempre carga el PATH del usuario: agrega donde suelen instalar Node
# el instalador oficial (/usr/local/bin) y Homebrew (/opt/homebrew/bin en Apple Silicon).
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"

pause_and_exit() {
  echo
  echo "$1"
  read -r -p "Presiona Enter para cerrar..." _
  exit 1
}

if ! command -v node >/dev/null 2>&1; then
  pause_and_exit "Node.js no está instalado. Descárgalo de https://nodejs.org (versión LTS) y vuelve a abrir este archivo."
fi

if [[ ! -d "client/node_modules" ]]; then
  echo "Instalando dependencias del cliente..."
  npm --prefix client ci || pause_and_exit "Algo falló al instalar dependencias. Revisa los mensajes de arriba."
fi

if [[ ! -f "client/dist/index.html" ]]; then
  echo "Compilando la interfaz..."
  npm run build || pause_and_exit "Algo falló al compilar. Revisa los mensajes de arriba."
fi

# server.js carga .env.local por su cuenta
node server.js
