/**
 * Client half of the dsh-my-monitor bundle: four metric rings (VRAM, RAM,
 * CPU, disk) in the composer dock — each a plain letter left of the ring and
 * the percent right of it — with a click-open details panel.
 *
 * Hand-written ES module — no build step, no @deepseek-ai requires. Only
 * `react` (and `react-dom` when the loader provides it) are required.
 */

window.__ModuleLoader__.load({
  id: '@local/dsh-my-monitor',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    let createPortal = null;
    try {
      const ReactDOM = require('react-dom');
      createPortal = ReactDOM.createPortal;
    } catch {
      createPortal = null; // degrade: panel renders inline (still anchor-positioned)
    }
    const { useState, useEffect, useRef, useId, useSyncExternalStore } = React;

    // --- Ring geometry (copied from ContextMeter: 14px square, 2px stroke) ---

    const RADIUS = 5.5;
    const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

    // --- Store: module singleton, ref-counted poller of /mymonitor/snapshot ---

    const SNAPSHOT_URL = '/mymonitor/snapshot';

    function createStore() {
      let snapshot = null;
      let status = 'connecting'; // 'connecting' | 'live' | 'disconnected'
      let errors = 0;
      let intervalMs = 1000;
      let controller = null;
      let timer = null;
      let disposed = false;
      let refcount = 0;
      const listeners = new Set();
      let current = { snapshot, status, errors, intervalMs };

      const emit = () => {
        current = { snapshot, status, errors, intervalMs };
        for (const listener of [...listeners]) listener();
      };

      const schedule = () => {
        if (timer !== null) clearTimeout(timer);
        timer = setTimeout(() => {
          timer = null;
          void poll();
        }, Math.max(intervalMs, 250));
      };

      async function poll() {
        if (disposed || controller !== null) return; // overlap skip
        controller = new AbortController();
        try {
          const res = await fetch(SNAPSHOT_URL, { signal: controller.signal, cache: 'no-store' });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const data = await res.json();
          errors = 0;
          snapshot = data;
          if (Number.isFinite(data.intervalMs) && data.intervalMs >= 250) intervalMs = data.intervalMs;
          status = 'live';
        } catch (error) {
          const aborted = error !== null && typeof error === 'object' && error.name === 'AbortError';
          if (!aborted) {
            errors += 1;
            if (errors >= 3) status = 'disconnected';
          }
        } finally {
          controller = null;
          emit();
          if (!disposed) schedule();
        }
      }

      const teardown = () => {
        disposed = true;
        if (timer !== null) {
          clearTimeout(timer);
          timer = null;
        }
        if (controller !== null) {
          controller.abort();
          controller = null;
        }
        snapshot = null;
        status = 'connecting';
        errors = 0;
        emit();
      };

      return {
        subscribe(listener) {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
        getSnapshot() {
          return current;
        },
        acquire() {
          refcount += 1;
          if (refcount === 1) {
            disposed = false;
            void poll();
          }
          let released = false;
          return () => {
            if (released) return;
            released = true;
            refcount -= 1;
            if (refcount <= 0) {
              refcount = 0;
              teardown();
            }
          };
        },
      };
    }

    const store = createStore();

    // --- Pure helpers ---

    const GB = 1024 ** 3;

    function formatGb(bytes) {
      if (!Number.isFinite(bytes)) return '—';
      return (bytes / GB).toFixed(1);
    }

    function formatGbFromKb(kb) {
      return formatGb(kb * 1024);
    }

    function formatGbFromMiB(mib) {
      return formatGb(mib * 1024 * 1024);
    }

    function colorBand(percent) {
      if (percent === null || percent === undefined || !Number.isFinite(percent)) return 'none';
      if (percent >= 95) return 'red';
      if (percent >= 75) return 'yellow';
      return 'green';
    }

    const METRICS = [
      { key: 'vram', letter: 'V' },
      { key: 'ram', letter: 'R' },
      { key: 'cpu', letter: 'C' },
      { key: 'disk', letter: 'D' },
    ];

    /** Extract ring display info for one metric from a snapshot. */
    function metricInfo(key, snapshot) {
      const part = snapshot === null || snapshot === undefined ? undefined : snapshot[key];
      if (part === undefined) return { percent: null, reason: 'no-data' };
      if (part.status === 'unavailable') {
        return { percent: null, reason: part.reason ?? 'no-data' };
      }
      return { percent: part.percent ?? null, reason: null };
    }

    // --- CSS: dswm- prefix, --dsw-alias-* tokens only ---

    const CSS = `
/* Dock row: like InputBar .dock — 12px gap and the reserved 22px secondary
   line so the row height matches the readings (trigger 20px line + 1px pads). */
.dswm-root {
  display: inline-flex; align-items: center; gap: 12px;
  min-height: calc(22px + var(--dsh-content-font-delta-secondary, 0px));
}
.dswm-gauge-wrap { position: relative; display: inline-flex; }
/* Copied from ContextMeter .trigger so the monitor row matches the context
   ring's typography, padding and hover states. */
.dswm-gauge {
  display: inline-flex; align-items: center; gap: 6px; flex: none;
  padding: 1px 8px;
  border: none;
  border-radius: var(--dsw-radius-sm);
  background: transparent;
  color: var(--dsw-alias-label-tertiary);
  font-family: inherit;
  font-size: var(--dsh-content-font-size-secondary, 13px);
  font-variant-numeric: tabular-nums;
  line-height: calc(20px + var(--dsh-content-font-delta-secondary, 0px));
  white-space: nowrap;
  cursor: pointer;
}
.dswm-gauge[aria-expanded='true'] {
  background: var(--dsw-alias-interactive-bg-hover);
  color: var(--dsw-alias-label-secondary);
}
@media (hover: hover) {
  .dswm-gauge:hover {
    background: var(--dsw-alias-interactive-bg-hover);
    color: var(--dsw-alias-label-secondary);
  }
}
/* Plain text left of the ring; inherits the trigger typography. */
.dswm-letter { flex: none; }
.dswm-pct { font-variant-numeric: tabular-nums; min-width: 3ch; text-align: right; }
/* Ring geometry 1:1 with ContextMeter: 14px viewBox, 2px stroke. Two-tone —
   gray track over the full circumference, colored arc for the percent. */
.dswm-track { fill: none; stroke: var(--dsw-alias-border-l3); stroke-width: 2; }
.dswm-fill { fill: none; stroke-width: 2; stroke-linecap: round; }
.dswm-fill-green { stroke: var(--dsw-alias-state-success-primary); }
.dswm-fill-yellow { stroke: var(--dsw-alias-state-warn-primary); }
.dswm-fill-red { stroke: var(--dsw-alias-state-error-primary); }
.dswm-fill-none { stroke: var(--dsw-alias-label-tertiary); }
.dswm-dim { opacity: 0.45; }
/* Panel surface copied from ContextMeter .panel: opaque menu background with
   the prominent elevation (hairline stroke included). Height is capped and
   scrolls so the panel can never overflow the window; the anchor placement
   below stays as before (flip-above fallback keeps it on-screen). */
.dswm-panel {
  position: fixed;
  top: anchor(bottom); left: anchor(center);
  translate: -50% 6px;
  position-try-fallbacks: --dswm-flip-above, --dswm-shift-left;
  z-index: 1100;
  box-sizing: border-box;
  min-width: 240px;
  max-width: calc(100vw - 24px);
  max-height: calc(100dvh - 12px - max(12px, var(--dsh-frame-overlay-top, 12px)));
  overflow: hidden auto;
  padding: 12px;
  border: 0;
  border-radius: var(--dsw-radius-lg);
  background: var(--dsw-specific-menu);
  backdrop-filter: var(--dsw-menu-backdrop-filter);
  --dsw-elevation-stroke-color: var(--dsw-alias-border-l1);
  box-shadow: var(--dsw-elevation-prominent);
  font-size: 12px;
  line-height: 20px;
  color: var(--dsw-alias-label-secondary);
}
@position-try --dswm-flip-above {
  top: auto; bottom: anchor(top); translate: -50% -6px;
}
@position-try --dswm-shift-left {
  left: anchor(left); translate: 0 6px;
}
.dswm-panel-header { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; margin-bottom: 6px; }
.dswm-panel-title { font-weight: 600; font-size: 13px; }
.dswm-panel-updated { color: var(--dsw-alias-label-tertiary); font-size: 11px; white-space: nowrap; }
.dswm-section { margin-top: 8px; }
.dswm-section:first-of-type { margin-top: 0; }
.dswm-section-title {
  font-size: 11px; font-weight: 600; letter-spacing: 0.4px;
  color: var(--dsw-alias-label-secondary); margin-bottom: 2px;
}
.dswm-row { display: flex; justify-content: space-between; gap: 12px; }
.dswm-row-label { color: var(--dsw-alias-label-secondary); }
.dswm-row-value { font-variant-numeric: tabular-nums; text-align: right; color: var(--dsw-alias-label-primary); }
.dswm-reason { color: var(--dsw-alias-label-tertiary); }
.dswm-dot {
  display: inline-block; width: 7px; height: 7px; border-radius: 50%;
  margin-right: 6px; flex: none; align-self: center;
}
.dswm-dot-green { background: var(--dsw-alias-state-success-primary); }
.dswm-dot-yellow { background: var(--dsw-alias-state-warn-primary); }
.dswm-dot-red { background: var(--dsw-alias-state-error-primary); }
.dswm-dot-none { background: var(--dsw-alias-label-tertiary); }
.dswm-disk-row { display: flex; align-items: center; gap: 4px; }
.dswm-disk-point { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dswm-disk-values { margin-left: auto; color: var(--dsw-alias-label-secondary); font-variant-numeric: tabular-nums; white-space: nowrap; }
`;

    // --- Components (defined inside apply so they close over `t`) ---

    function Ring({ percent, band }) {
      const p = percent === null || percent === undefined ? 0 : Math.max(0, Math.min(100, percent));
      return h('svg', { viewBox: '0 0 14 14', width: 14, height: 14, 'aria-hidden': true },
        h('circle', { className: 'dswm-track', cx: 7, cy: 7, r: RADIUS }),
        p > 0 ? h('circle', {
          className: `dswm-fill dswm-fill-${band}`,
          cx: 7,
          cy: 7,
          r: RADIUS,
          strokeDasharray: `${CIRCUMFERENCE * p / 100} ${CIRCUMFERENCE}`,
          transform: 'rotate(-90 7 7)',
        }) : null,
      );
    }

    function DetailsPanel({ metricKey, snapshot, anchorName, t, onClose }) {
      const panelRef = useRef(null);
      const [, setClockTick] = useState(0);

      // Live "Updated N s ago" + live data comes from the store subscription above.
      useEffect(() => {
        const id = setInterval(() => setClockTick((x) => x + 1), 1000);
        return () => clearInterval(id);
      }, []);

      useEffect(() => {
        const onKeyDown = (event) => {
          if (event.key === 'Escape') onClose();
        };
        document.addEventListener('keydown', onKeyDown);
        return () => document.removeEventListener('keydown', onKeyDown);
      }, [onClose]);

      useEffect(() => {
        const onPointerDown = (event) => {
          const target = event.target;
          if (target instanceof Node) {
            if (panelRef.current !== null && panelRef.current.contains(target)) return;
            if (target.closest('.dswm-gauge-wrap') !== null) return; // trigger handles its own toggle
          }
          onClose();
        };
        document.addEventListener('pointerdown', onPointerDown, true);
        return () => document.removeEventListener('pointerdown', onPointerDown, true);
      }, [onClose]);

      const info = metricInfo(metricKey, snapshot);
      const updatedSeconds = snapshot !== null && Number.isFinite(snapshot.t)
        ? Math.max(0, Math.round((Date.now() - snapshot.t) / 1000))
        : null;

      const header = h('div', { className: 'dswm-panel-header' },
        h('span', { className: 'dswm-panel-title' }, t('panel.title')),
        h('span', { className: 'dswm-panel-updated' },
          updatedSeconds === null ? '' : t('panel.updated', { seconds: updatedSeconds })),
      );

      const row = (label, value) => h('div', { className: 'dswm-row', key: label },
        h('span', { className: 'dswm-row-label' }, label),
        h('span', { className: 'dswm-row-value' }, value),
      );

      const reasonLine = (reason) => h('div', { className: 'dswm-row' },
        h('span', { className: 'dswm-reason' }, t(`reason.${reason}`)));

      const sections = [];

      // VRAM
      {
        const part = snapshot?.vram;
        const body = [];
        if (part !== undefined && part.status === 'ok') {
          const usedGiB = part.gpus.reduce((sum, g) => sum + g.usedMiB, 0) / 1024;
          const totalGiB = part.gpus.reduce((sum, g) => sum + g.totalMiB, 0) / 1024;
          body.push(row(t('vram.used'), `${usedGiB.toFixed(1)} / ${totalGiB.toFixed(1)} ${t('unit.gb')}`));
          body.push(row(t('vram.percent'), `${Math.round(part.percent)}%`));
          if (part.gpus.length > 1) {
            body.push(row(t('vram.gpus'), String(part.gpus.length)));
          }
        } else {
          body.push(reasonLine(info.reason ?? 'no-data'));
        }
        sections.push(h('div', { className: 'dswm-section', key: 'vram' },
          h('div', { className: 'dswm-section-title' }, t('ring.vram')),
          body,
        ));
      }

      // RAM
      {
        const part = snapshot?.ram;
        const body = [];
        if (part !== undefined && part.status === 'ok') {
          body.push(row(t('ram.total'), `${formatGbFromKb(part.totalKb)} ${t('unit.gb')}`));
          body.push(row(t('ram.used'), `${formatGbFromKb(part.usedKb)} ${t('unit.gb')}`));
          body.push(row(t('ram.free'), `${formatGbFromKb(part.freeKb)} ${t('unit.gb')}`));
          body.push(row(t('ram.shared'), `${formatGbFromKb(part.sharedKb)} ${t('unit.gb')}`));
          body.push(row(t('ram.buffcache'), `${formatGbFromKb(part.buffCacheKb)} ${t('unit.gb')}`));
          body.push(row(t('ram.available'), `${formatGbFromKb(part.availableKb)} ${t('unit.gb')}`));
        } else {
          body.push(reasonLine(info.reason ?? 'no-data'));
        }
        sections.push(h('div', { className: 'dswm-section', key: 'ram' },
          h('div', { className: 'dswm-section-title' }, t('ring.ram')),
          body,
        ));
      }

      // CPU
      {
        const part = snapshot?.cpu;
        const body = [];
        if (part !== undefined && part.status === 'ok') {
          body.push(row(t('cpu.overall'), `${Math.round(part.percent)}%`));
          body.push(row(t('cpu.busy'), `${part.busyCores} / ${part.totalCores}`));
          body.push(row(t('cpu.threshold'), `${part.thresholdPct}%`));
          if (Array.isArray(part.loadavg) && part.loadavg.length === 3) {
            body.push(row(t('cpu.loadavg'),
              `${part.loadavg[0].toFixed(2)} / ${part.loadavg[1].toFixed(2)} / ${part.loadavg[2].toFixed(2)}`));
          }
        } else {
          body.push(reasonLine(info.reason ?? 'no-data'));
        }
        sections.push(h('div', { className: 'dswm-section', key: 'cpu' },
          h('div', { className: 'dswm-section-title' }, t('ring.cpu')),
          body,
        ));
      }

      // Disk (host already sorts worst-first)
      {
        const part = snapshot?.disk;
        const body = [];
        if (part !== undefined && part.status === 'ok' && Array.isArray(part.mounts) && part.mounts.length > 0) {
          for (const m of part.mounts) {
            const band = colorBand(m.percent);
            body.push(h('div', { className: 'dswm-row dswm-disk-row', key: m.mountpoint },
              h('span', { className: `dswm-dot dswm-dot-${band}`, 'aria-hidden': true }),
              h('span', { className: 'dswm-disk-point' }, m.mountpoint),
              h('span', { className: 'dswm-disk-values' },
                `${formatGb(m.usedBytes)} / ${formatGb(m.totalBytes)} ${t('unit.gb')} · ${Math.round(m.percent)}%`),
            ));
          }
        } else {
          body.push(reasonLine(info.reason ?? 'no-data'));
        }
        sections.push(h('div', { className: 'dswm-section', key: 'disk' },
          h('div', { className: 'dswm-section-title' }, t('ring.disk')),
          body,
        ));
      }

      const panel = h('div', {
        ref: panelRef,
        className: 'dswm-panel',
        style: { positionAnchor: anchorName },
        role: 'dialog',
        'aria-label': t('panel.title'),
      }, header, sections);

      return createPortal === null ? panel : createPortal(panel, document.body);
    }

    function GaugeRing({ metricKey, letter, snapshot, dim, open, onToggle, anchorName, t }) {
      const info = metricInfo(metricKey, snapshot);
      const band = colorBand(info.percent);
      const unavailable = info.percent === null;
      const aria = unavailable
        ? t('ring.aria.unavailable', { metric: t(`ring.${metricKey}`) })
        : t('ring.aria', { metric: t(`ring.${metricKey}`), percent: Math.round(info.percent) });
      const title = unavailable && info.reason !== null && info.reason !== 'no-data'
        ? `${t(`ring.${metricKey}`)} — ${t(`reason.${info.reason}`)}`
        : aria;
      return h('span', { className: `dswm-gauge-wrap${dim ? ' dswm-dim' : ''}`, style: { anchorName } },
        h('button', {
          type: 'button',
          className: 'dswm-gauge',
          'aria-label': aria,
          title,
          'aria-haspopup': 'dialog',
          'aria-expanded': open,
          onClick: onToggle,
        },
          h('span', { className: 'dswm-letter', 'aria-hidden': true }, letter),
          h(Ring, { percent: info.percent, band: unavailable ? 'none' : band }),
          h('span', { className: 'dswm-pct' }, unavailable ? '—' : `${Math.round(info.percent)}%`),
        ),
      );
    }

    function MonitorRings({ t }) {
      const state = useSyncExternalStore(store.subscribe, store.getSnapshot);
      const [openMetric, setOpenMetric] = useState(null);
      const uid = useId();
      const anchorName = `--dswm-${uid.replaceAll(':', '')}`;
      const snapshot = state.snapshot;

      useEffect(() => store.acquire(), []);

      // Close the panel when its metric becomes unavailable.
      useEffect(() => {
        if (openMetric === null) return;
        const part = snapshot === null || snapshot === undefined ? undefined : snapshot[openMetric];
        if (part !== undefined && part.status === 'unavailable') setOpenMetric(null);
      }, [snapshot, openMetric]);

      const dim = state.status === 'disconnected'
        || (snapshot !== null && Number.isFinite(snapshot.t)
          && Date.now() - snapshot.t > 5 * Math.max(state.intervalMs, 250));

      return h('span', { className: 'dswm-root' },
        h('style', { dangerouslySetInnerHTML: { __html: CSS } }),
        METRICS.map(({ key, letter }) => {
          const open = openMetric === key;
          return h(GaugeRing, {
            key,
            metricKey: key,
            letter,
            snapshot,
            dim,
            open,
            anchorName,
            t,
            onToggle: () => setOpenMetric(open ? null : key),
          });
          // Note: the panel for the open metric is rendered once, after the map,
          // so exactly one panel exists at a time.
        }),
        openMetric !== null ? h(DetailsPanel, {
          metricKey: openMetric,
          snapshot,
          anchorName,
          t,
          onClose: () => setOpenMetric(null),
        }) : null,
      );
    }

    // --- Locale dictionary (English) ---

    const NS = 'dsh-my-monitor';
    const en = {
      'plugin.title': 'System monitor',
      'ring.vram': 'VRAM',
      'ring.ram': 'RAM',
      'ring.cpu': 'CPU',
      'ring.disk': 'Disk',
      'ring.aria': '{metric} {percent} percent used',
      'ring.aria.unavailable': '{metric} unavailable',
      'unit.gb': 'GB',
      'panel.title': 'System resources',
      'panel.updated': 'Updated {seconds} s ago',
      'vram.used': 'Used',
      'vram.percent': 'Percent',
      'vram.gpus': 'GPUs',
      'ram.total': 'Total',
      'ram.used': 'Used',
      'ram.free': 'Free',
      'ram.shared': 'Shared',
      'ram.buffcache': 'Buff-cache',
      'ram.available': 'Available',
      'cpu.overall': 'Overall',
      'cpu.busy': 'Busy cores',
      'cpu.threshold': 'Busy-core threshold',
      'cpu.loadavg': 'Load average',
      'reason.disabled': 'Disabled in configuration',
      'reason.not-found': 'nvidia-smi not found',
      'reason.probe-failed': 'Probe failed',
      'reason.empty': 'No data returned',
      'reason.unparsable': 'Unparsable output',
      'reason.unreadable': 'Source unreadable',
      'reason.backoff': 'Temporarily paused',
      'reason.probe-in-flight': 'Probe in progress',
      'reason.no-data': 'Waiting for data',
    };

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { en }), 'dsh-my-monitor: dictionaries');
        const t = ctx.locale.bind(NS);

        ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register({
          name: 'conversation.composer.dock',
          id: 'system-monitor',
          order: 2,
          label: 'System monitor',
        }, () => h(MonitorRings, { t })));
      },
    };
  },
});