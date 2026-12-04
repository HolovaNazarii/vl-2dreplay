#!/usr/bin/env bash
# Builds the website into the given folder: ./web/build.sh <folder> [extra dotnet options]
set -euo pipefail
out=$(mkdir -p "$1" && cd "$1" && pwd); shift
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
dotnet publish web/VrfWeb.csproj -c Release -o "$tmp" -v q "$@"
cp -r "$tmp/wwwroot/." viewer/* "$out/"
find "$out" \( -name '*.br' -o -name '*.gz' \) -delete
# the website has no data folder: web.js provides the replays
sed -i -e '/\.\.\/data\/names\.js/d' \
       -e 's#<script src="../data/index.js".*#<script src="web.js"></script>#' \
       -e 's#<link rel="stylesheet" href="style.css">#&\n<link rel="stylesheet" href="web.css">#' "$out/index.html"
touch "$out/.nojekyll"   # GitHub Pages would skip the _framework folder
rm -rf "$tmp"
