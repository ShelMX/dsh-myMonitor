#!/usr/bin/env bash
# Установка dsh-my-monitor в профиль DSH (по умолчанию — web).
#
#   ./install.sh [profile]
#
# Делает ровно два действия в профиле: добавляет каталог репозитория как
# зависимость pnpm (`link:`) и регистрирует его в dsh.profile.bundles —
# это делает `dsh plugin --profile <name> add <каталог>`. Полный протокол —
# AGENTS.md.
set -euo pipefail

if [ "$(id -u)" -eq 0 ]; then
  echo "install.sh: не запускать от root" >&2
  exit 1
fi
if [ -z "${HOME:-}" ]; then
  echo "install.sh: HOME не задан" >&2
  exit 1
fi

PROFILE="${1:-web}"
PKG_NAME="@local/dsh-my-monitor"
REPO_DIR="$(cd "$(dirname "$0")" && pwd)"
PROFILE_DIR="${DSH_HOME:-$HOME/.dsh}/profiles/$PROFILE"

echo "[1/4] Проверка окружения"
command -v dsh >/dev/null 2>&1 || {
  echo "install.sh: CLI dsh не найден в PATH; установите DeepSeek Harness" >&2
  exit 1
}
command -v pnpm >/dev/null 2>&1 || {
  echo "install.sh: pnpm не найден в PATH (нужен для dsh plugin add)" >&2
  exit 1
}
echo "ok: dsh $(dsh --version 2>/dev/null || echo '?'), pnpm есть"

echo "[2/4] dsh plugin --profile $PROFILE add $REPO_DIR"
dsh plugin --profile "$PROFILE" add "$REPO_DIR"

echo "[3/4] Проверка регистрации в профиле $PROFILE"
if [ ! -f "$PROFILE_DIR/package.json" ]; then
  echo "install.sh: $PROFILE_DIR/package.json не найден" >&2
  exit 1
fi
grep -q "\"$PKG_NAME\"" "$PROFILE_DIR/package.json" || {
  echo "install.sh: $PKG_NAME не зарегистрирован в профиле" >&2
  exit 1
}
echo "ok: $PKG_NAME в зависимостях профиля $PROFILE"

echo "[4/4] Готово"
echo "Перезапустите профиль (dsh --profile $PROFILE) и проверьте ряд колец V R C D"
echo "в доке композера. Установка завершена без ошибок."
exit 0