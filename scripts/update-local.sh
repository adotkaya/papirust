#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

if command -v ld.lld >/dev/null 2>&1; then
  export RUSTFLAGS="${RUSTFLAGS:+$RUSTFLAGS }-C link-arg=-fuse-ld=lld"
fi
export CARGO_PROFILE_RELEASE_INCREMENTAL=true

if ! npx tauri build --no-bundle -- --offline; then
  echo "Offline build failed; retrying with network access..."
  npx tauri build --no-bundle
fi

BIN_DIR="$HOME/.local/bin"
ICON_BASE="$HOME/.local/share/icons/hicolor"
APP_DIR="$HOME/.local/share/applications"

install -Dm755 "$ROOT_DIR/src-tauri/target/release/papirust" "$BIN_DIR/papirust"
install -Dm644 "$ROOT_DIR/src-tauri/icons/32x32.png" "$ICON_BASE/32x32/apps/papirust.png"
install -Dm644 "$ROOT_DIR/src-tauri/icons/128x128.png" "$ICON_BASE/128x128/apps/papirust.png"
install -Dm644 "$ROOT_DIR/src-tauri/icons/128x128@2x.png" "$ICON_BASE/256x256/apps/papirust.png"
install -Dm644 "$ROOT_DIR/src-tauri/icons/icon.png" "$ICON_BASE/512x512/apps/papirust.png"

mkdir -p "$APP_DIR"
cat <<EOF > "$APP_DIR/papirust.desktop"
[Desktop Entry]
Type=Application
Name=Papirust
Comment=Local desktop reading and note-taking application for books and papers
Exec=$BIN_DIR/papirust
Icon=papirust
Terminal=false
Categories=Office;Education;Literature;
StartupWMClass=papirust
Keywords=books;papers;pdf;epub;reading;notes;
EOF

command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database "$APP_DIR" || true
command -v gtk-update-icon-cache >/dev/null 2>&1 && gtk-update-icon-cache -f -t "$ICON_BASE" || true

echo "Installed Papirust to $BIN_DIR/papirust ($(du -h "$BIN_DIR/papirust" | cut -f1))"
