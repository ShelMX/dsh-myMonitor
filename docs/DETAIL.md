# dsh-my-monitor

System monitor rings for the DSH composer dock: VRAM, RAM, CPU and disk fill
rings below the composer. Click a ring for a details panel. The host plugin
samples `/proc` and `nvidia-smi` and serves the latest snapshot at
`/mymonitor/snapshot`; the client plugin polls that route same-origin.

## Features

- Four rings in `conversation.composer.dock` (id `system-monitor`, order 2),
  fixed order V · R · C · D — an unavailable metric shows a gray "—" ring and
  never shifts the others.
- Ring geometry copied from the DSH `ContextMeter`: 14×14 viewBox, radius
  5.5, 2 px stroke, `rotate(-90 7 7)`; 0% draws no arc.
- Color bands: <75% green (`--dsw-alias-state-success-primary`), 75–94.9%
  yellow (`--dsw-alias-state-warn-primary`), ≥95% red
  (`--dsw-alias-state-error-primary`); unavailable uses
  `--dsw-alias-label-tertiary`.
- Details panel: CSS-anchor portal on `document.body`, `role="dialog"`,
  closes on Escape, outside pointerdown or re-click; one panel at a time;
  closes by itself when its metric becomes unavailable; live-updating
  "Updated N s ago" header. English strings go through the locale service.
- Metrics:
  - VRAM — `nvidia-smi --query-gpu=memory.used,memory.total` (MiB → GB),
    worst GPU of N drives the ring. Probed with a 2 s timeout, no overlap;
    3 consecutive failures back off to a probe every 60 s; `ENOENT` backs
    off to a probe every 5 min; success resets the counters.
  - RAM — `/proc/meminfo`, used = MemTotal − MemAvailable (cache is not
    counted as used).
  - CPU — `/proc/stat` delta between ticks (steal counts as busy); first
    tick only seeds the baseline ("—" until the second sample); busy cores
    are per-core utilization ≥ threshold (inclusive).
  - Disk — `/proc/self/mountinfo` + `fs.statfsSync`, df semantics
    used/(used+avail); pseudo filesystems filtered; `statfs` re-read every
    `diskRefreshMs`; the ring shows the worst mount, the panel lists every
    mount worst-first.
- Store: per-tab singleton, ref-counted; fetch with `AbortController`
  overlap-skip; reschedules at `max(intervalMs, 250)`; 3 consecutive errors
  mark the rings disconnected (dimmed); data older than 5 intervals is
  stale (dimmed); everything tears down at refcount 0.

## Configuration

Set in the bundle patch row (`cordis.patch.yml`) or a profile override:

| Key | Default | Range | Meaning |
|---|---|---|---|
| `intervalMs` | `1000` | 250–60000 | Sampling tick for all metrics. |
| `coreBusyThresholdPct` | `50` | 0–100 | Per-core utilization at or above which a core counts as busy (inclusive). |
| `diskRefreshMs` | `30000` | 5000–600000 | Cache lifetime of `statfs` results. |
| `excludeFilesystems` | `[]` | string[] | Extra fstype names to exclude beyond the built-in pseudo set. |
| `metrics.cpu/ram/vram/disk` | `true` | boolean | Per-metric toggles. |

Disabled metrics keep their snapshot key with `status: "unavailable"` and
`reason: "disabled"` and null numerics; the client renders the gray "—"
ring. The CPU's first sample has `status: "pending"` with null percent
(seeding only), also rendered as "—".

## Limitations

- VRAM requires NVIDIA GPUs and `nvidia-smi` on the host `PATH`; without it
  the VRAM ring stays gray with the reason in the tooltip.
- CPU percent needs two ticks; the first second shows "—".
- Disk usage is refreshed at most every `diskRefreshMs`; hot-plugged
  filesystems appear on the next refresh.
- The details panel uses CSS anchor positioning; browsers without support
  fall back through `position-try` candidates and otherwise show the panel
  at the viewport origin.
- The route is unauthenticated beyond the standard connection fence
  (`requestRejection`); it exposes aggregate system load only.
- English only.