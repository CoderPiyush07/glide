#!/usr/bin/env bash
# Build release/Glide-Setup-<version>.exe from dist/Glide-win32-x64.
# Uses native Linux makensis; if makensis is not on PATH, downloads the
# pinned Debian nsis + nsis-common packages into .scratch/ over HTTPS
# and verifies their SHA-256 checksums (from packages.debian.org)
# before extracting or running anything. electron-builder's NSIS route
# needs Wine for the uninstaller, which is not available in every
# build environment, so the installer script is hand-written.
set -euo pipefail
cd "$(dirname "$0")/.."
VERSION=$(node -p "require('./package.json').version")
EST_KB=$(du -sk dist/Glide-win32-x64 | cut -f1)
mkdir -p release .scratch/tmp
# NSIS mmaps its compressed payload; small /tmp (tmpfs) runs out on Electron 45.
export TMPDIR="$PWD/.scratch/tmp"

if command -v makensis >/dev/null 2>&1; then
  MAKENSIS=makensis
else
  NSIS_HOME=.scratch/nsis
  if [ ! -x "$NSIS_HOME/usr/bin/makensis" ]; then
    mkdir -p "$NSIS_HOME"
    base=https://deb.debian.org/debian/pool/main/n/nsis
    tmp=$(mktemp -d)
    trap 'rm -rf "$tmp"' EXIT
    curl -fsSL -o "$tmp/nsis.deb" "$base/nsis_3.13-1_amd64.deb"
    curl -fsSL -o "$tmp/nsis-common.deb" "$base/nsis-common_3.13-1_all.deb"
    # Pinned SHA-256 for nsis/nsis-common 3.13-1 (Debian sid).
    # Update these together with the version in the URLs above.
    cat > "$tmp/SHA256SUMS" <<'EOF'
12a93aea3d2ee7f54c6c6449cc0b72ed7fbf7de8f53b639974a0a983175c5f06  nsis.deb
5d66cf54a09214dd7874a038a94af42894066d1fb136d662619528b0c7ed1c8c  nsis-common.deb
EOF
    (cd "$tmp" && sha256sum -c SHA256SUMS)
    dpkg-deb -x "$tmp/nsis.deb" "$NSIS_HOME"
    dpkg-deb -x "$tmp/nsis-common.deb" "$NSIS_HOME"
  fi
  MAKENSIS="$PWD/$NSIS_HOME/usr/bin/makensis"
  export NSISDIR="$PWD/$NSIS_HOME/usr/share/nsis"
fi

"$MAKENSIS" -DVERSION="$VERSION" -DESTIMATED_KB="$EST_KB" installer/glide.nsi
ls -la "release/Glide-Setup-$VERSION.exe"
sha256sum "release/Glide-Setup-$VERSION.exe"
