# dsh-myMonitor

A DSH plugin: four system resource rings (VRAM, RAM, CPU, disk) in the composer dock of the DSH web profile.

[![ci](https://github.com/ShelMX/dsh-myMonitor/actions/workflows/ci.yml/badge.svg)](https://github.com/ShelMX/dsh-myMonitor/actions/workflows/ci.yml)
[![release](https://img.shields.io/github/v/release/ShelMX/dsh-myMonitor)](https://github.com/ShelMX/dsh-myMonitor/releases)
[![license](https://img.shields.io/badge/license-MIT%20%2F%20CC%20BY%204.0-blue)](LICENSE)

[Русский](README.md) · English · [中文](README.zh.md)

## Table of contents

- [Status and supported platforms](#status-and-supported-platforms)
- [Features](#features)
- [Screenshot / diagram](#screenshot--diagram)
- [Installation](#installation)
- [Configuration](#configuration)
- [Dependencies](#dependencies)
- [Security](#security)
- [Development](#development)
- [Releases](#releases)
- [Limitations](#limitations)
- [License](#license)

## Status and supported platforms

| Parameter | Value |
|---|---|
| Status | in progress: owner acceptance is pending, visual confirmation not done yet |
| OS | Ubuntu 24.04 (verified); macOS — expected to work, not verified |
| DSH | ≥ 0.2.2-rc.5, profile `web` |
| Runtime | Node ≥ 24.9.0 (the `engines` requirement of DSH) |
| Data | none: no database, no external storage; the snapshot lives in host memory |
| Ports | no own ports: the route is served by the DSH web server |

## Features

| Feature | What it does | Limit |
|---|---|---|
| Four rings in the dock | A V·R·C·D row in the `conversation.composer.dock` slot; fixed order | an unavailable metric shows a gray "—"; the other rings never shift |
| Host-side metric collection | once per second: `/proc/stat`, `/proc/meminfo`, `/proc/loadavg`, `/proc/self/mountinfo` + `statfs`; VRAM via `nvidia-smi` | rate is `intervalMs` (250–60000 ms) |
| Color bands | green < 75%, yellow 75–94.9%, red ≥ 95% | bands are fixed |
| Click-to-open details panel | per metric: fill, busy cores, load average, mount list | one panel at a time; closes on Escape, outside click or re-click |
| Stale-data signalling | data older than 5 intervals dims the rings; 3 consecutive fetch errors mark them disconnected | thresholds are hard-coded in the client |
| Configuration without code | interval, busy-core threshold, disk refresh rate, filesystem exclusions, per-metric toggles | values go in the profile plugin row |
| Resilient `nvidia-smi` polling | 2 s timeout, no overlap; 3 failures back off to 60 s; missing binary backs off to 5 min | without an NVIDIA GPU the V ring stays gray |

## Screenshot / diagram

![A row of four rings V, R, C, D in the DSH composer dock and the details panel opened by a click](docs/assets/rings.svg)

## Installation

```bash
git clone https://github.com/ShelMX/dsh-myMonitor.git
cd dsh-myMonitor
./install.sh            # adds the bundle to the web profile
./scripts/verify.sh     # expected: verify: OK
```

After installing, restart the profile (`dsh --profile web`) and check the ring row
in the composer dock. Full protocol — [`AGENTS.md`](AGENTS.md); parameters —
[`docs/CONFIG.md`](docs/CONFIG.md).

## Configuration

Values go in the bundle row of `cordis.patch.yml` or in a profile override.

| Parameter | Default | Meaning |
|---|---|---|
| `intervalMs` | `1000` | sampling tick for all metrics, 250–60000 ms |
| `coreBusyThresholdPct` | `50` | a core counts as busy at utilization ≥ threshold, 0–100 |
| `diskRefreshMs` | `30000` | `statfs` cache lifetime, 5000–600000 ms |
| `excludeFilesystems` | `[]` | extra filesystem types beyond the built-in pseudo set |
| `metrics.cpu/ram/vram/disk` | `true` | per-metric on/off toggles |

Full list with ranges — [`docs/CONFIG.md`](docs/CONFIG.md).

## Dependencies

| Name | Why | Link | Version | License | Required |
|---|---|---|---|---|---|
| DeepSeek Harness | host: web server, slots, locale, connection auth | `https://github.com/deepseek-ai/deepseek-harness` | ≥ 0.2.2-rc.5 | MIT | required |
| Node.js | runtime of the host plugin | `https://nodejs.org/` | ≥ 24.9.0 | MIT | required (via DSH) |
| `nvidia-smi` | VRAM metric (ships with the NVIDIA driver) | `https://www.nvidia.com/` | — | proprietary | optional: without it the V ring is gray |

## Security

- The plugin holds no secrets: it reads and stores nothing; the repository contains none, CI runs `scripts/repo_secret_scan.py`.
- The `/mymonitor/snapshot` route is served by the DSH web server and guarded by DSH connection auth (`requestRejection`); foreign requests are rejected.
- The snapshot contains aggregate load metrics only: no process names, file contents, addresses or personal data.
- The route answers GET only, with `cache-control: no-store`.
- Report vulnerabilities via [`SECURITY.en.md`](SECURITY.en.md), not public issues.

## Development

```bash
node --test test/collector.test.mjs    # 18 tests
./scripts/verify.sh                    # syntax + tests + secret scan
```

Pre-release gates — the project's repository-design standard (workspace,
`docs/REPO-STANDARD.md`), §9. Design — [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md),
operations — [`docs/OPERATIONS.md`](docs/OPERATIONS.md).

## Releases

[`CHANGELOG.md`](CHANGELOG.md) and [Releases](https://github.com/ShelMX/dsh-myMonitor/releases).

## Limitations

- Verified on Ubuntu 24.04 with the `web` profile only; macOS and the desktop profile are expected to work but are not verified.
- VRAM needs an NVIDIA GPU and `nvidia-smi` on `PATH`; without them the V ring is gray (the reason is in the tooltip), other metrics keep working.
- The CPU percent needs a second tick: the first second shows "—".
- Disk covers only actually mounted filesystems (pseudo filesystems are filtered); refresh is no more often than `diskRefreshMs`, hot-plugged mounts appear at the next refresh.
- The details panel uses CSS anchor positioning; without browser support it falls back through `position-try`, otherwise it appears at the viewport origin.
- The interface is English only (`locale/en.json`).

## License

MIT (code) / [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) (docs).
Full text — [`LICENSE`](LICENSE).