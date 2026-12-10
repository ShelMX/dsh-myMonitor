#!/usr/bin/env python3
"""Сканер секретов репозитория (правило «Фильтрация внутреннего и секреты», §7.3).

Использование:
    python3 scripts/repo_secret_scan.py [каталог]

Каталог по умолчанию — текущий. Проверяются:

1. Имена файлов: ``*.env`` (кроме ``.env.example``), ``*.pem``, ``*.key``.
2. Дампы баз данных: ``*.dump``, ``*.sql.gz`` — всегда; ``*.sql``, ``*.sqlite``,
   ``*.db``, ``*.sqlite3`` — если больше 1 МБ.
3. Значения токенов: префиксы GitHub PAT (``ghp_``), OpenAI/Anthropic (``sk-``),
   Brevo (``xkeysib-``), Google (``ya29.``) и заголовок ``Bearer <токен>``.
4. Заголовки приватных ключей (``-----BEGIN … PRIVATE KEY-----``).
5. Строки подключения с учётными данными (``scheme://user:pass@``).

Каждая находка печатается как ``файл:строка: тип``; при нахождении хотя бы одной
код возврата 1. Без находок печатается ``OK: секретов не найдено``.

Шаг CI: ``.github/workflows/ci.yml``. Скрипт не читает бинарные файлы и каталоги
``.git``, ``node_modules``, ``venv``, кэши; сам себя пропускает (его исходный код
содержит образцы, а не секреты).
"""

from __future__ import annotations

import os
import re
import sys

SKIP_DIRS = {
    ".git", "node_modules", "venv", ".venv", "__pycache__", ".pytest_cache",
    ".mypy_cache", ".ruff_cache", "dist", "build", ".cache", "coverage",
}

SKIP_FILE_NAMES = {os.path.basename(__file__)}

# --- Образцы значений (соберины из фрагментов, чтобы не срабатывать на себя) ---

TOKEN_PATTERNS = [
    re.compile(r"\bghp_[A-Za-z0-9]{36,}"),          # GitHub personal access token
    re.compile(r"\bsk-[A-Za-z0-9\-_]{20,}"),         # OpenAI / Anthropic style
    re.compile(r"\bxkeysib-[A-Za-z0-9\-]{20,}"),     # Brevo / Sendinblue
    re.compile(r"\bya29\.[A-Za-z0-9\-_]{10,}"),      # Google OAuth
    re.compile(r"\bBearer\s+[A-Za-z0-9\-._~+/]{16,}"),
]

PRIVATE_KEY = re.compile(r"-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----")

CONN_CREDENTIALS = re.compile(
    r"\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|rediss|amqps?|mssql"
    r"|https?)://[^\s/:@]+:[^\s/:@]+@"
)

FORBIDDEN_SUFFIXES = (".pem", ".key")
DUMP_ALWAYS = (".dump", ".sql.gz")
DUMP_LARGE = (".sql", ".sqlite", ".sqlite3", ".db")
DUMP_SIZE_LIMIT = 1_000_000  # 1 МБ


def is_env_file(name: str) -> bool:
    if name == ".env.example":  # шаблон с плейсхолдерами — разрешён
        return False
    return name == ".env" or name.startswith(".env.")


def scan_file(root: str, path: str, findings: list[str]) -> None:
    rel = os.path.relpath(path, root)
    name = os.path.basename(path)

    # 1. Имена файлов.
    if is_env_file(name):
        findings.append(f"{rel}:1: forbidden filename ({name}: env-файл)")
        return
    lower = name.lower()
    if lower.endswith(FORBIDDEN_SUFFIXES):
        findings.append(f"{rel}:1: forbidden filename ({name}: ключ/сертификат)")
        return

    # 2. Дампы: по имени и по размеру.
    size = os.path.getsize(path)
    if lower.endswith(DUMP_ALWAYS):
        findings.append(f"{rel}:1: dump file by name ({name})")
        return
    if lower.endswith(DUMP_LARGE) and size > DUMP_SIZE_LIMIT:
        findings.append(f"{rel}:1: large database dump ({name}, {size} bytes)")
        return

    # 3–5. Содержимое. Бинарные файлы и очень большие пропускаем.
    if size > 5_000_000:
        return
    try:
        with open(path, "rb") as fh:
            raw = fh.read()
    except OSError:
        return
    if b"\x00" in raw:
        return  # бинарный
    text = raw.decode("utf-8", errors="replace")

    for lineno, line in enumerate(text.splitlines(), start=1):
        for pattern in TOKEN_PATTERNS:
            match = pattern.search(line)
            if match is not None:
                findings.append(f"{rel}:{lineno}: token pattern ({match.group(0)[:12]}…)")
        if PRIVATE_KEY.search(line):
            findings.append(f"{rel}:{lineno}: private key header")
        if CONN_CREDENTIALS.search(line):
            findings.append(f"{rel}:{lineno}: connection string with credentials")


def main(argv: list[str]) -> int:
    root = os.path.abspath(argv[1] if len(argv) > 1 else ".")
    if not os.path.isdir(root):
        print(f"not a directory: {root}", file=sys.stderr)
        return 2

    findings: list[str] = []
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = sorted(d for d in dirnames if d not in SKIP_DIRS)
        for filename in sorted(filenames):
            if filename in SKIP_FILE_NAMES:
                continue
            scan_file(root, os.path.join(dirpath, filename), findings)

    if findings:
        for finding in findings:
            print(finding)
        print(f"FAIL: найдено находок: {len(findings)}", file=sys.stderr)
        return 1

    print("OK: секретов не найдено")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))