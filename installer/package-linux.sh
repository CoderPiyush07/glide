#!/usr/bin/env bash
# Package the Linux spike AppImage (x64) into release/.
# Step 1 only: editor/import/captions/export; recording is stubbed
# until the PipeWire portal step (docs/linux-spike.md). The file
# whitelist + exclusions live in package.json build.files and mirror
# installer/package-win.sh — internal test/preview folders and the
# Windows capture helper must never ship.
set -euo pipefail
cd "$(dirname "$0")/.."
VERSION=$(node -p "require('./package.json').version")
APPIMAGE="release/Glide-$VERSION-linux-x64.AppImage"
mkdir -p release .scratch/tmp
export TMPDIR="$PWD/.scratch/tmp"

./node_modules/.bin/electron-builder --linux AppImage --x64 --publish never

if [ ! -f "$APPIMAGE" ]; then
  echo "MISSING AppImage: $APPIMAGE" >&2; exit 1
fi

# Leak guard: unpack the AppImage and prove the payload is clean,
# same spirit as the Windows packaging guard (commit 15e9951).
VERIFY=.scratch/linux-verify
rm -rf "$VERIFY"
mkdir -p "$VERIFY"
cp "$APPIMAGE" "$VERIFY/Glide.AppImage"
chmod +x "$VERIFY/Glide.AppImage"
(cd "$VERIFY" && ./Glide.AppImage --appimage-extract >/dev/null)
APP="$VERIFY/squashfs-root/resources/app"
for f in package.json src/main.js src/platform.js src/index.html \
  src/tinyasr-worker.js src/vendor/tinyasr.wasm; do
  if [ ! -f "$APP/$f" ]; then echo "MISSING from AppImage: $f" >&2; exit 1; fi
done
for d in privacy-shield-test voice-cleanup-test readme-redo-preview \
  native website clips-premium tinyasr-prototype test installer; do
  if [ -e "$APP/$d" ]; then
    echo "Internal/Windows folder leaked into AppImage: $d" >&2; exit 1
  fi
done
if find "$APP" -name '*.exe' -o -name 'koffi*' | grep -q .; then
  echo "Windows binary/koffi leaked into AppImage" >&2; exit 1
fi
node -e "const p=require('./$APP/package.json'); if(p.version!==require('./package.json').version){console.error('version mismatch',p.version);process.exit(1)} console.log('packaged version',p.version)"
ls -la "$APPIMAGE"
sha256sum "$APPIMAGE"
