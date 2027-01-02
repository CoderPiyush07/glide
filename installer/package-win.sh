#!/usr/bin/env bash
# Package dist/Glide-win32-x64 (portable Windows build).
# - Electron 45 is much larger than 33; prune locales to en-US.
# - koffi 3 splits platform binaries into optional packages and a Linux
#   install only fetches the Linux one, so fetch the win32-x64 package
#   explicitly (integrity-checked against the npm registry metadata)
#   or click detection / overlay affinity would silently not load.
# - No asar: the native capture helper must be a real file to spawn, and
#   the TinyASR worker/WASM load from plain files exactly as in dev.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p .scratch/tmp
export TMPDIR="$PWD/.scratch/tmp"

KOFFI_VERSION=$(node -p "require('./node_modules/koffi/package.json').version")
WIN_KOFFI="node_modules/@koromix/koffi-win32-x64"
if [ ! -f "$WIN_KOFFI/win32_x64/koffi.node" ]; then
  echo "Fetching @koromix/koffi-win32-x64@$KOFFI_VERSION for the Windows package…"
  tmp=$(mktemp -d)
  trap 'rm -rf "$tmp"' EXIT
  (cd "$tmp" && npm pack --silent "@koromix/koffi-win32-x64@$KOFFI_VERSION" >/dev/null)
  tarball=$(ls "$tmp"/*.tgz)
  expected=$(npm view "@koromix/koffi-win32-x64@$KOFFI_VERSION" dist.integrity)
  actual="sha512-$(openssl dgst -sha512 -binary "$tarball" | openssl base64 -A)"
  if [ "$actual" != "$expected" ]; then
    echo "koffi win32 tarball integrity mismatch" >&2
    exit 1
  fi
  mkdir -p "$WIN_KOFFI"
  tar -xzf "$tarball" -C "$WIN_KOFFI" --strip-components=1
fi

./node_modules/.bin/electron-packager . Glide \
  --icon=logo/glide.ico --platform=win32 --arch=x64 \
  --out=dist --overwrite --asar=false \
  --ignore="^/dist" --ignore="^/test" --ignore="screenshot.*\.png$" \
  --ignore="^/bench" --ignore="^/vendor-tmp" --ignore="^/\.scratch" \
  --ignore="demo-export.*\.webm$" --ignore="\.zip$" \
  --ignore="^/node_modules/\.package-lock" \
  --ignore="^/native/.*\.(cpp|sh)$" \
  --ignore="^/logo-options" --ignore="^/logo/" \
  --ignore="^/installer" --ignore="^/release" --ignore="^/docs" \
  --ignore="^/tinyasr-prototype" --ignore="^/website" --ignore="^/website-" --ignore="^/clips-" --ignore="demo-preview.*\.(mp4|jpg)$" --ignore="glide-demo-cover\.jpg$" \
  --ignore="^/privacy-shield-test" --ignore="^/voice-cleanup-test" --ignore="^/readme-redo-preview" \
  --ignore="^/\.gitignore$" \
  --ignore="^/node_modules/@koromix/koffi-(linux|darwin|freebsd|openbsd|android)" \
  --ignore="^/node_modules/koffi/doc"

APP="dist/Glide-win32-x64"
# Prune non-Windows koffi binaries + empty devDependency shells packager
# leaves behind (only koffi + its win32 binary are runtime deps).
rm -rf "$APP/resources/app/node_modules/@koromix/koffi-linux-x64" \
  "$APP/resources/app/node_modules/@koromix/koffi-darwin-x64" \
  "$APP/resources/app/node_modules/@koromix/koffi-darwin-arm64"
find "$APP/resources/app/node_modules" -depth -type d -empty -delete
# Prune Chromium locales to en-US (49 MB -> ~0.5 MB).
find "$APP/locales" -name '*.pak' ! -name 'en-US.pak' -delete

# Verify the pieces that silently break on Windows if missing.
for f in \
  "$APP/Glide.exe" \
  "$APP/resources/app/package.json" \
  "$APP/resources/app/src/main.js" \
  "$APP/resources/app/src/tinyasr-worker.js" \
  "$APP/resources/app/src/tinyasr-store.js" \
  "$APP/resources/app/src/vendor/tinyasr.wasm" \
  "$APP/resources/app/src/preload-overlay.js" \
  "$APP/resources/app/native/glide-capture.exe" \
  "$APP/resources/app/node_modules/@koromix/koffi-win32-x64/win32_x64/koffi.node" \
  "$APP/locales/en-US.pak"; do
  if [ ! -f "$f" ]; then echo "MISSING from package: $f" >&2; exit 1; fi
done
if find "$APP/resources/app/node_modules/@koromix" -maxdepth 1 -name 'koffi-linux*' | grep -q .; then
  echo "Linux koffi binary leaked into Windows package" >&2; exit 1
fi
# Internal test/preview folders must never ship in the installer.
for d in privacy-shield-test voice-cleanup-test readme-redo-preview; do
  if [ -e "$APP/resources/app/$d" ]; then
    echo "Internal folder leaked into Windows package: $d" >&2; exit 1
  fi
done
node -e "const p=require('./$APP/resources/app/package.json'); if(p.version!==require('./package.json').version){console.error('version mismatch',p.version);process.exit(1)} console.log('packaged version',p.version)"
du -sh "$APP"
