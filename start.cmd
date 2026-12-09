@echo off
setlocal
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js no esta instalado o no esta en el PATH.
  pause
  exit /b 1
)

if not exist "client\node_modules" (
  echo Instalando dependencias del cliente...
  call npm --prefix client ci || goto :error
)

if not exist "client\dist\index.html" (
  echo Compilando la interfaz...
  call npm run build || goto :error
)

rem server.js carga .env.local por su cuenta
node server.js
goto :eof

:error
echo.
echo Algo fallo al preparar la app. Revisa los mensajes de arriba.
pause
exit /b 1
