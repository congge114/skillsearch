#!/usr/bin/env sh
set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_DIR="$(CDPATH= cd -- "$SCRIPT_DIR/.." && pwd)"
TARGET_DIR="${HOME}/.gemini/config/plugins/skillsearch"
MODE="copy"

while [ $# -gt 0 ]; do
  case "$1" in
    --target)
      shift
      TARGET_DIR="$1"
      ;;
    --symlink)
      MODE="symlink"
      ;;
    -h|--help)
      echo "Usage: sh scripts/install.sh [--target <dir>] [--symlink]"
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      exit 1
      ;;
  esac
  shift
done

if [ ! -f "$REPO_DIR/plugin.json" ]; then
  echo "Error: plugin.json not found in $REPO_DIR" >&2
  exit 1
fi

PARENT_DIR="$(dirname -- "$TARGET_DIR")"
mkdir -p "$PARENT_DIR"

if [ "$MODE" = "symlink" ]; then
  if [ -e "$TARGET_DIR" ] || [ -L "$TARGET_DIR" ]; then
    rm -rf "$TARGET_DIR"
  fi
  ln -s "$REPO_DIR" "$TARGET_DIR"
  echo "Linked $TARGET_DIR -> $REPO_DIR"
else
  TMP_DIR="${TARGET_DIR}.tmp.$$"
  rm -rf "$TMP_DIR"
  mkdir -p "$TMP_DIR"

  cp "$REPO_DIR/plugin.json" "$TMP_DIR/"
  cp "$REPO_DIR/package.json" "$TMP_DIR/"
  [ -f "$REPO_DIR/README.md" ] && cp "$REPO_DIR/README.md" "$TMP_DIR/"
  cp -R "$REPO_DIR/assets" "$TMP_DIR/"
  cp -R "$REPO_DIR/lib" "$TMP_DIR/"
  cp -R "$REPO_DIR/sidecars" "$TMP_DIR/"
  cp -R "$REPO_DIR/skills" "$TMP_DIR/"
  cp -R "$REPO_DIR/scripts" "$TMP_DIR/"
  chmod +x "$TMP_DIR/scripts/cli.mjs" "$TMP_DIR/scripts/install.sh" "$TMP_DIR/scripts/uninstall.sh" 2>/dev/null || true

  if [ -e "$TARGET_DIR" ] || [ -L "$TARGET_DIR" ]; then
    rm -rf "$TARGET_DIR"
  fi
  mv "$TMP_DIR" "$TARGET_DIR"
  echo "Installed SkillSearch plugin to $TARGET_DIR"
fi

echo ""
echo "Next steps:"
echo "  1. Open Customizations -> Plugins in Antigravity and confirm 'SkillSearch' is enabled."
echo "  2. Open the SkillSearch panel in Antigravity's right auxiliary pane (or click its sidecar:// link in chat)."
echo "  3. Standalone local preview: npm run dev (opens on http://127.0.0.1:4399)."
