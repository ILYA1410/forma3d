#!/bin/bash
set -eu
cd -- "$(dirname -- "$0")"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v node >/dev/null 2>&1; then
  printf '%s\n' 'Для запуска установите Node.js LTS с https://nodejs.org/ и откройте этот файл снова.'
  exit 1
fi
exec node "./mac-server.mjs" "$@"
