/**
 * Host half of the dsh-my-monitor bundle.
 *
 * Samples system metrics on a fixed tick and serves the latest snapshot at
 * the exact route `/mymonitor/snapshot` (outside `/api`). The client plugin
 * polls that route same-origin and renders the dock rings.
 */

import { createCollector } from './collector.js';

export const name = 'dsh-my-monitor';
export const inject = ['webServer', 'connection'];

const DEFAULTS = {
  intervalMs: 1000,
  coreBusyThresholdPct: 50,
  diskRefreshMs: 30000,
  excludeFilesystems: [],
  metrics: { cpu: true, ram: true, vram: true, disk: true },
};

/**
 * Hand-rolled Standard Schema (no dependencies). cordis calls
 * `Config["~standard"].validate(raw)` and accepts `{value}` or `{issues}`.
 */
export const Config = {
  '~standard': {
    version: 1,
    vendor: 'dsh-my-monitor',
    validate(value) {
      const issues = [];
      const src = (value !== null && typeof value === 'object' && !Array.isArray(value)) ? value : {};

      const bounded = (key, min, max, fallback) => {
        const raw = src[key];
        if (raw === undefined) return fallback;
        if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < min || raw > max) {
          issues.push({ message: `${key} must be a number between ${min} and ${max}`, path: [key] });
          return fallback;
        }
        return raw;
      };

      const intervalMs = bounded('intervalMs', 250, 60000, DEFAULTS.intervalMs);
      const coreBusyThresholdPct = bounded('coreBusyThresholdPct', 0, 100, DEFAULTS.coreBusyThresholdPct);
      const diskRefreshMs = bounded('diskRefreshMs', 5000, 600000, DEFAULTS.diskRefreshMs);

      let excludeFilesystems = DEFAULTS.excludeFilesystems;
      if (src.excludeFilesystems !== undefined) {
        if (!Array.isArray(src.excludeFilesystems) || src.excludeFilesystems.some((x) => typeof x !== 'string')) {
          issues.push({ message: 'excludeFilesystems must be an array of strings', path: ['excludeFilesystems'] });
        } else {
          excludeFilesystems = [...src.excludeFilesystems];
        }
      }

      const metricsSrc = (src.metrics !== null && typeof src.metrics === 'object' && !Array.isArray(src.metrics)) ? src.metrics : {};
      const metrics = {};
      for (const key of ['cpu', 'ram', 'vram', 'disk']) {
        const raw = metricsSrc[key];
        if (raw === undefined) metrics[key] = DEFAULTS.metrics[key];
        else if (typeof raw === 'boolean') metrics[key] = raw;
        else issues.push({ message: `metrics.${key} must be a boolean`, path: ['metrics', key] });
      }

      if (issues.length > 0) return { issues };
      return { value: { intervalMs, coreBusyThresholdPct, diskRefreshMs, excludeFilesystems, metrics } };
    },
  },
};

/**
 * Start the sampler and register the snapshot route.
 * @param {object} ctx cordis host context (webServer, connection).
 * @param {object} config validated configuration.
 */
export function apply(ctx, config) {
  const collector = createCollector(config);
  let snapshot = null;
  let ticking = false;

  const tick = async () => {
    if (ticking) return; // overlap guard: a slow sample never stacks
    ticking = true;
    try {
      snapshot = await collector.sample();
    } catch (error) {
      ctx.logger?.warn?.('dsh-my-monitor: sample failed', error);
    } finally {
      ticking = false;
    }
  };

  ctx.effect(() => {
    void tick(); // immediate seed so the first GET answers right away
    const timer = setInterval(() => { void tick(); }, config.intervalMs);
    return () => clearInterval(timer);
  }, 'dsh-my-monitor: tick');

  ctx.effect(() => {
    const disposer = ctx.webServer.register({
      kind: 'exact',
      path: '/mymonitor/snapshot',
      handler(req, res) {
        const rej = ctx.connection.requestRejection(req);
        if (rej !== undefined) {
          res.statusCode = rej;
          res.end();
          return;
        }
        if (req.method !== 'GET') {
          res.statusCode = 405;
          res.setHeader('allow', 'GET');
          res.end();
          return;
        }
        res.setHeader('cache-control', 'no-store');
        res.setHeader('content-type', 'application/json; charset=utf-8');
        res.end(JSON.stringify(snapshot ?? { v: 1, t: Date.now(), intervalMs: config.intervalMs }));
      },
    });
    return () => {
      if (typeof disposer === 'function') disposer();
    };
  }, 'dsh-my-monitor: route');
}