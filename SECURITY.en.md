# Security policy

## How to report

A private security advisory on GitHub: **Security → Advisories → New draft
private vulnerability report**. Public issues must not be used for
vulnerabilities.

## What counts as a secret

- Tokens and keys of any provider (GitHub, OpenAI/Anthropic, Brevo, Google and
  similar), `Bearer …` headers;
- connection strings with login and password (`scheme://user:pass@…`);
- private keys and certificates (`-----BEGIN … PRIVATE KEY-----`, `*.pem`,
  `*.key`), `.env` files with real values, database dumps.

This product has no secrets by construction: the plugin reads and stores no
credentials; the configuration holds only numeric thresholds and lists. The
repository must not contain secrets: CI runs `scripts/repo_secret_scan.py`, and
any finding fails the build.

## Access model

- The `/mymonitor/snapshot` route is served by the DSH web server and guarded by
  DSH connection auth (`connection.requestRejection`): requests without a valid
  DSH session are rejected.
- The snapshot contains aggregate load metrics only (CPU/RAM/VRAM/disk
  percentages, busy cores, load average, mounted filesystems with volumes): no
  process names, file contents, network addresses or personal data.
- Answers are GET-only, with `cache-control: no-store`; nothing is written to
  the system.

## What we promise

- Secrets are never committed or printed; the secret scanner is a mandatory CI
  step.
- Nothing is exposed externally: the plugin uses DSH's existing web server and
  its authorization and listens on no port of its own.

## What is not a vulnerability

- Aggregate system metrics available to an authenticated DSH user: this is the
  plugin's purpose.
- A gray VRAM ring without `nvidia-smi` — expected behaviour, not a leak.
- Disk usage refreshed no more often than `diskRefreshMs` — that is a cache,
  not a vulnerability.