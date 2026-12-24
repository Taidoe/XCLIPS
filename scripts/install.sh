#!/usr/bin/env bash
# XCLIPS installer for macOS / Linux
# Usage:  curl -fsSL https://raw.githubusercontent.com/Taidoe/XCLIPS/main/scripts/install.sh | bash
#         bash install.sh [--launch] [--dir <folder>]
# Downloads the latest XCLIPS release and extracts it to ~/XCLIPS (safe to re-run to update).
set -euo pipefail

REPO="Taidoe/XCLIPS"
DEST="${XCLIPS_DIR:-$HOME/XCLIPS}"
LAUNCH=0
while [ $# -gt 0 ]; do
  case "$1" in
    --launch) LAUNCH=1 ;;
    --dir) [ $# -ge 2 ] || { echo "Missing value for --dir"; exit 1; }; DEST="$2"; shift ;;
    -h|--help) echo "Usage: install.sh [--launch] [--dir <folder>]"; exit 0 ;;
    *) echo "Unknown option: $1"; exit 1 ;;
  esac
  shift
done

need() { command -v "$1" >/dev/null 2>&1 || { echo "Missing required tool: $1"; exit 1; }; }
need curl; need unzip

echo "XCLIPS installer"
echo "  Install folder: $DEST"

# 1. Find the extension zip on the latest GitHub release (fall back to the main branch zip).
URL="$(curl -fsSL "https://api.github.com/repos/$REPO/releases/latest" 2>/dev/null \
  | grep -o '"browser_download_url": *"[^"]*\.zip"' | head -n1 | sed 's/.*"\(https[^"]*\)"/\1/' || true)"
[ -n "$URL" ] || URL="https://github.com/$REPO/archive/refs/heads/main.zip"
echo "  Downloading: $URL"

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
curl -fsSL -o "$TMP/xclips.zip" "$URL"
unzip -q "$TMP/xclips.zip" -d "$TMP/x"

# The zip may hold the files at its root or inside one folder.
SRC="$TMP/x"
if [ ! -f "$SRC/manifest.json" ]; then
  FOUND="$(find "$TMP/x" -maxdepth 3 -name manifest.json | head -n1 || true)"
  [ -n "$FOUND" ] || { echo "Downloaded archive does not contain manifest.json"; exit 1; }
  SRC="$(dirname "$FOUND")"
fi

# 2. Install / update (replace old extension files, keep the folder).
mkdir -p "$DEST"
rm -rf "$DEST/src" "$DEST/icons"
cp -R "$SRC/." "$DEST/"
VER="$(grep -o '"version_name": *"[^"]*"' "$DEST/manifest.json" | sed 's/.*"\([^"]*\)"$/\1/' || true)"
[ -n "$VER" ] || VER="$(grep -o '"version": *"[^"]*"' "$DEST/manifest.json" | sed 's/.*"\([^"]*\)"$/\1/' || true)"
echo "  Installed XCLIPS $VER"

# 3. Copy the folder path to the clipboard.
if command -v pbcopy >/dev/null 2>&1; then printf '%s' "$DEST" | pbcopy && echo "  Folder path copied to clipboard"
elif command -v wl-copy >/dev/null 2>&1; then printf '%s' "$DEST" | wl-copy && echo "  Folder path copied to clipboard"
elif command -v xclip >/dev/null 2>&1; then printf '%s' "$DEST" | xclip -selection clipboard && echo "  Folder path copied to clipboard"
fi

# 4. Detect an installed Chromium browser.
OS="$(uname -s)"
BROWSER=""; BNAME=""
if [ "$OS" = "Darwin" ]; then
  for app in "Google Chrome" "Comet" "Microsoft Edge" "Brave Browser" "Chromium" "Vivaldi" "Opera"; do
    if [ -d "/Applications/$app.app" ] || [ -d "$HOME/Applications/$app.app" ]; then BROWSER="$app"; BNAME="$app"; break; fi
  done
else
  for b in google-chrome google-chrome-stable comet microsoft-edge microsoft-edge-stable brave-browser brave chromium chromium-browser vivaldi opera; do
    if command -v "$b" >/dev/null 2>&1; then BROWSER="$b"; BNAME="$b"; break; fi
  done
fi

open_url() {
  if [ "$OS" = "Darwin" ]; then open -a "$BROWSER" "$1" >/dev/null 2>&1 || true
  else ( "$BROWSER" "$1" >/dev/null 2>&1 & ) ; fi
}

if [ "$LAUNCH" = "1" ] && [ -n "$BROWSER" ]; then
  echo "  Launching $BNAME with XCLIPS loaded..."
  if [ "$OS" = "Darwin" ]; then
    open -na "$BROWSER" --args --load-extension="$DEST" "https://x.com" || true
  else
    ( "$BROWSER" --load-extension="$DEST" "https://x.com" >/dev/null 2>&1 & )
  fi
  echo "  Note: recent Google Chrome versions ignore --load-extension; if XCLIPS does not appear, use the steps below."
elif [ -n "$BROWSER" ]; then
  open_url "chrome://extensions"
fi

echo
echo "Next steps (once per browser):"
echo "  1. Open chrome://extensions${BNAME:+ in $BNAME}"
echo "  2. Turn on Developer mode (top right)"
echo "  3. Click 'Load unpacked' and choose: $DEST"
echo "  4. Open https://x.com and click the XCLIPS icon on any post with a video"
