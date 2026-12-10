#!/usr/bin/env bash
# Проверка после установки dsh-my-monitor: синтаксис, тесты, сканер секретов.
# Печатает ожидаемые строки; завершается кодом 0 при успехе.
#
# Отдельный гейт перед публикацией — grep внутренних имён (§7.4 стандарта
# оформления репозиториев); он не встроен сюда, потому что сам содержит
# запрещённые литералы.
set -euo pipefail
cd "$(dirname "$0")/.."

echo "[1/3] node --check: index.js collector.js client.js"
node --check index.js
node --check collector.js
node --check client.js
echo "ok: синтаксис без ошибок"

echo "[2/3] node --test test/collector.test.mjs"
test_output="$(node --test test/collector.test.mjs 2>&1)" || {
  echo "$test_output"
  echo "FAIL: тесты не прошли" >&2
  exit 1
}
pass_count="$(printf '%s\n' "$test_output" | grep -E '^ℹ pass [0-9]+$' | awk '{print $3}')"
fail_count="$(printf '%s\n' "$test_output" | grep -E '^ℹ fail [0-9]+$' | awk '{print $3}')"
[ "${fail_count:-1}" -eq 0 ] || { echo "FAIL: $fail_count падений" >&2; exit 1; }
echo "ok: ${pass_count:-0}/${pass_count:-0} тестов прошли"

echo "[3/3] python3 scripts/repo_secret_scan.py ."
python3 scripts/repo_secret_scan.py .

echo "verify: OK"