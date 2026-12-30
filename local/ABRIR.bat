@echo off
chcp 65001 >nul
title Probar Nam Nam
if not exist "%~dp0app\programa\node.exe" (
  echo Primero hay que extraer la carpeta:
  echo clic derecho en el archivo .zip, "Extraer todo", y abrir ABRIR desde la carpeta nueva.
  echo.
  pause
  exit /b 1
)
cd /d "%~dp0app"
programa\node.exe local\arrancar.js
echo.
echo El programa se detuvo.
pause
