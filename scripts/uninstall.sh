#!/usr/bin/env sh
set -eu

TARGET_DIR="${HOME}/.gemini/config/plugins/skillsearch"
DATA_DIR="${HOME}/.gemini/antigravity/plugin_data/skillsearch"
KEEP_DATA=0

while [ $# -gt 0 ]; do
  case "$1" in
    --target)
      shift
      TARGET_DIR="$1"
      ;;
    --keep-data)
      KEEP_DATA=1
      ;;
    -h|--help)
      echo "Usage: sh scripts/uninstall.sh [--target <dir>] [--keep-data]"
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      exit 1
      ;;
  esac
  shift
done

if [ -e "$TARGET_DIR" ] || [ -L "$TARGET_DIR" ]; then
  rm -rf "$TARGET_DIR"
  echo "Removed plugin directory: $TARGET_DIR"
else
  echo "Plugin directory not found: $TARGET_DIR"
fi

if [ "$KEEP_DATA" -eq 0 ] && [ -d "$DATA_DIR" ]; then
  rm -rf "$DATA_DIR"
  echo "Removed plugin data directory: $DATA_DIR"
fi
