#!/bin/sh
# Cross-compile the Windows capture helper from Linux (zig bundles mingw-w64).
# NOTE: the Python `ziglang` package is currently UNPINNED. Record
# `python3 -m ziglang version` with any rebuilt helper, and pin an
# exact version (pip install ziglang==<version>) before relying on
# reproducible native builds. See THIRD_PARTY_NOTICES.md.
set -e
cd "$(dirname "$0")"
python3 -m ziglang c++ -target x86_64-windows-gnu -O2 -s glide-capture.cpp -o glide-capture.exe \
  -ld3d11 -ldxgi -lmfplat -lmfreadwrite -lmfuuid -lole32 -static-libgcc -static-libstdc++
ls -la glide-capture.exe
