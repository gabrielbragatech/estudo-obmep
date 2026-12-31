@echo off
rem Estudo OBMEP - abre o app (duplo clique aqui ou no atalho da area de trabalho).
setlocal
cd /d "%~dp0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0servidor\iniciar.ps1"
if errorlevel 1 (
  echo.
  echo O app nao abriu. Veja a mensagem que apareceu na tela.
  echo Se precisar, mande o arquivo dados\registro.log para o Claude.
  echo.
  pause
)
endlocal
