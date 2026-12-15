#!/bin/sh
# Baut den Ordner dist/ nur mit den Dateien, die die Website wirklich braucht (für Cloudflare Pages).
# Nicht dabei: ios-app, tests, supabase (Migrationen), email, Notizen. Aufruf: sh build-web.sh
set -e
cd "$(dirname "$0")"
rm -rf dist && mkdir dist
cp ./*.html ./*.js ./*.css manifest.webmanifest favicon.ico dist/
rm -f dist/worker.js # läuft als Worker, nicht als Datei
cp -R icons fonts vendor dist/
cp _headers dist/
echo "dist/ gebaut: $(find dist -type f | wc -l | tr -d ' ') Dateien, $(du -sh dist | cut -f1)"
BIG=$(find dist -type f -size +25000k)
[ -z "$BIG" ] || { echo "ZU GROSS für Cloudflare Pages (über 25 MiB):"; echo "$BIG"; exit 1; }
