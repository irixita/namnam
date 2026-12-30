#!/bin/bash
# Arma el .zip para probar en Windows sin instalar nada: descomprimir y abrir
# ABRIR.bat. Uso: local/armar-paquete.sh <carpeta de trabajo> <zip de salida>
set -euo pipefail
raiz=$(cd "$(dirname "$0")/.." && pwd)
trabajo=$1 salida=$2 node=node-v22.24.0-win-x64
mkdir -p "$trabajo" && cd "$trabajo"
if [ ! -f node.exe ]; then
  curl -sSfO "https://nodejs.org/dist/v22.24.0/$node.zip"
  curl -sSf https://nodejs.org/dist/v22.24.0/SHASUMS256.txt | grep " $node.zip$" | sha256sum -c
  unzip -qoj "$node.zip" "$node/node.exe" "$node/LICENSE"
fi
rm -rf NamNam-prueba "$salida"
app=NamNam-prueba/app
mkdir -p $app/programa
cp "$raiz/local/ABRIR.bat" NamNam-prueba/
cp node.exe LICENSE $app/programa/
# Lo que está guardado en git, sin las pruebas ni los documentos.
git -C "$raiz" archive HEAD db netlify public local package.json package-lock.json | tar -x -C $app
find $app -name '*.test.js' -delete
npm ci --omit=dev --no-audit --no-fund --silent --prefix $app
npm ci --no-audit --no-fund --silent --prefix $app/local
find $app -path '*pglite/dist*' \( -name '*.map' -o -name '*.tar.gz' -o -name '*.cjs' \) -delete
zip -qr9 "$salida" NamNam-prueba
