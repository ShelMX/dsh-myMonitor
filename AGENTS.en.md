# Agent rules: dsh-myMonitor

Product: a DSH plugin — four system resource rings (VRAM, RAM, CPU, disk) in the
composer dock of the web profile. Environment: Ubuntu 24.04, DSH `web`, Node ≥ 24.9.0.
Step order — the project's repository-design standard (workspace,
`docs/REPO-STANDARD.md`) §6. A step is skipped only with an explicit note
«not applicable, because …».

## 1. Compliance check

| What | Command | Expected |
|---|---|---|
| OS | `lsb_release -ds` (or `sw_vers` on macOS) | Ubuntu 22.04/24.04; macOS — see section 2 |
| DSH | `dsh --version` | ≥ 0.2.2-rc.5 |
| Profile | `ls ~/.dsh/profiles/web` | directory exists |
| Node | `node --version` | ≥ 24.9.0 (the `engines` requirement of DSH) |
| pnpm | `pnpm --version` | version printed (needed for `dsh plugin add`) |
| GPU (optional) | `command -v nvidia-smi` | path to the binary; without it the V ring stays gray |

Any mandatory row that does not match → **stop**, name the row and what was expected.
A missing `nvidia-smi` is not a mismatch: the plugin installs and works without it.

## 2. Porting (optional)

- Other OS: the collector reads `/proc` and calls `nvidia-smi` — that is Linux.
  On macOS there is no `/proc`: CPU/RAM/disk stay unavailable (gray rings),
  the plugin loads but collects no metrics. Not verified — treat as unknown.
- Other DSH app type: the client is declared for the `web` platform only
  (`package.json` → `dsh.client.platform`). The desktop profile is not verified.
- Verified: Ubuntu 24.04, profile `web`, DSH 0.2.2-rc.5, Node 24. Not verified:
  macOS, the desktop profile, other DSH versions.

## 3. Installation

```bash
git clone https://github.com/ShelMX/dsh-myMonitor.git
cd dsh-myMonitor
./install.sh                 # profile web by default; or: ./install.sh <profile>
./scripts/verify.sh          # expected: verify: OK
```

`install.sh` runs `dsh plugin --profile web add <repository-dir>`:
pnpm adds the dependency `@local/dsh-my-monitor` with a `link:` spec
and registers the bundle in the profile's `dsh.profile.bundles`
(`~/.dsh/profiles/web/package.json`). Check: the profile file has both entries;
after restarting the profile (`dsh --profile web`) the V R C D row appears in
the composer dock.

## 4. Dependencies

Not applicable, because the plugin has no npm dependencies: the host half is
plain Node (`node:child_process`, `node:fs`), the client uses the React provided
by the DSH loader. The only external option is `nvidia-smi` from the NVIDIA
driver for the V ring (see section 1); no installation is needed without a GPU.

## 5. Configuration

1. Values go in the plugin row of `cordis.patch.yml` (or in the user profile
   layer). Keys and ranges — [`docs/CONFIG.md`](docs/CONFIG.md):
   `intervalMs`, `coreBusyThresholdPct`, `diskRefreshMs`, `excludeFilesystems`,
   `metrics.*`. There are no secrets in the configuration.
2. Success check: restart the profile; the dock rings should update every
   `intervalMs` and the details panel should open on click.
3. Rollback: restore the previous values in `cordis.patch.yml` (or remove the
   plugin row: `dsh plugin --profile web remove @local/dsh-my-monitor`).

## 6. Update and rollback

- Update: `git -C <repository-dir> pull` (the bundle is linked into the profile
  via `link:`, no reinstall is needed), then restart the profile.
- Rollback: `git -C <repository-dir> checkout <previous tag or commit>`
  and restart the profile. There are no migrations: no state is stored.

## 7. Behavior rules

- Secrets are neither read nor printed: the plugin needs none at all.
- The live profile `~/.dsh/profiles/**` is not edited by hand: only via
  `dsh plugin --profile …` or the profile layer.
- Before a commit — the gates: `./scripts/verify.sh` and
  `python3 scripts/repo_secret_scan.py .` (expected: `OK: секретов не найдено`),
  plus the internal-names grep from §7.4 of the standard.
- Before publishing — the §9 checklist of the standard (the tag and Release are
  made only by the stage after owner acceptance; until then `[Unreleased]` lives
  in `CHANGELOG.md`).
- On test or scanner failure — do not publish, name the finding and fix it.

## 8. What must not be changed

- The live profile and other plugins' files.
- The bundle's public contract: the package name `@local/dsh-my-monitor`, the
  slot `conversation.composer.dock` (id `system-monitor`), the route
  `/mymonitor/snapshot` and the snapshot format (`v: 1`), the config key names.
- The task wording and the logic of `index.js`/`collector.js`/`client.js` without
  running the tests: behavior is covered by the 18 tests of `test/collector.test.mjs`.
- Secrets and internal site names never enter the repository (§7 of the standard).

Verified: Ubuntu 24.04, 2026-12-10.