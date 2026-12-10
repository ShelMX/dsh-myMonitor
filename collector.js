/**
 * System metric collection for dsh-my-monitor.
 *
 * Pure parsing/derivation functions are exported for unit tests; the Linux
 * readers (/proc, statfs, nvidia-smi) live behind `createCollector`.
 * No external dependencies.
 */

import { execFile } from 'node:child_process';
import { readFileSync, statfsSync } from 'node:fs';

const CPU_FIELDS = ['user', 'nice', 'system', 'idle', 'iowait', 'irq', 'softirq', 'steal'];

/**
 * Parse /proc/stat. The aggregate `cpu` line becomes `total`; per-core lines
 * (`cpu0`, `cpu1`, ...) become `cores`. Guest/guest-nice columns are ignored
 * (the kernel already counts them inside `user`).
 * @param {string} text raw /proc/stat content.
 * @returns {{total: {user:number,nice:number,system:number,idle:number,iowait:number,irq:number,softirq:number,steal:number,total:number}, cores: Array<{name:string}&Record<string,number>>}}
 */
export function parseProcStat(text) {
  const total = { user: 0, nice: 0, system: 0, idle: 0, iowait: 0, irq: 0, softirq: 0, steal: 0, total: 0 };
  const cores = [];
  for (const line of String(text).split('\n')) {
    if (!line.startsWith('cpu')) continue;
    const parts = line.trim().split(/\s+/);
    const name = parts[0];
    const nums = parts.slice(1, 9).map(Number);
    if (nums.length < 8 || nums.some((n) => !Number.isFinite(n))) continue;
    const entry = {};
    CPU_FIELDS.forEach((field, i) => { entry[field] = nums[i]; });
    entry.total = nums.reduce((a, b) => a + b, 0);
    if (name === 'cpu') Object.assign(total, entry);
    else cores.push({ name, ...entry });
  }
  return { total, cores };
}

/**
 * CPU utilization between two /proc/stat samples. `steal` counts as busy
 * (it is time the CPU was not available to anyone).
 * @param {{total:Record<string,number>,cores:Array<Record<string,number>>}} prev
 * @param {{total:Record<string,number>,cores:Array<Record<string,number>>}} next
 * @param {number|null} [lastPercent] percent reused when the total delta is zero.
 * @returns {{percent:number|null, perCore:Array<{name:string,percent:number|null}>, totalDelta:number}}
 */
export function cpuDelta(prev, next, lastPercent = null) {
  const totalDelta = next.total.total - prev.total.total;
  const prevIdle = prev.total.idle + prev.total.iowait;
  const nextIdle = next.total.idle + next.total.iowait;
  let percent;
  if (totalDelta <= 0) percent = lastPercent ?? null;
  else percent = Math.max(0, Math.min(100, 100 * (1 - (nextIdle - prevIdle) / totalDelta)));
  const perCore = next.cores.map((core, i) => {
    const before = prev.cores[i];
    if (before === undefined) return { name: core.name, percent: null };
    const dTotal = core.total - before.total;
    const dIdle = (core.idle + core.iowait) - (before.idle + before.iowait);
    return { name: core.name, percent: dTotal > 0 ? Math.max(0, Math.min(100, 100 * (1 - dIdle / dTotal))) : null };
  });
  return { percent, perCore, totalDelta };
}

/**
 * Count cores whose utilization is at or above the threshold (inclusive).
 * Accepts plain numbers or `{percent}` objects from `cpuDelta`; null percents
 * (no delta yet) are never busy.
 * @param {Array<number|{percent:number|null}>} perCore
 * @param {number} thresholdPct
 * @returns {number}
 */
export function busyCores(perCore, thresholdPct) {
  let count = 0;
  for (const entry of perCore) {
    const p = typeof entry === 'number' ? entry
      : (entry === null || entry === undefined ? null : entry.percent);
    if (p !== null && p !== undefined && p >= thresholdPct) count += 1;
  }
  return count;
}

const MEMINFO_MAP = {
  MemTotal: 'memTotalKb',
  MemFree: 'memFreeKb',
  MemAvailable: 'memAvailableKb',
  Buffers: 'buffersKb',
  Cached: 'cachedKb',
  Shmem: 'shmemKb',
};

/**
 * Parse /proc/meminfo. Missing fields default to 0 (tolerant by design).
 * @param {string} text raw /proc/meminfo content.
 * @returns {{memTotalKb:number,memFreeKb:number,memAvailableKb:number,buffersKb:number,cachedKb:number,shmemKb:number}}
 */
export function parseMeminfo(text) {
  const out = { memTotalKb: 0, memFreeKb: 0, memAvailableKb: 0, buffersKb: 0, cachedKb: 0, shmemKb: 0 };
  for (const line of String(text).split('\n')) {
    const m = /^(\w+):\s+(\d+)\s+kB/.exec(line);
    if (m !== null && MEMINFO_MAP[m[1]] !== undefined) out[MEMINFO_MAP[m[1]]] = Number(m[2]);
  }
  return out;
}

/** used = MemTotal − MemAvailable (page cache is reclaimable, not used). */
export function memUsedKb(info) {
  return Math.max(0, info.memTotalKb - info.memAvailableKb);
}

/** Filesystem types that never represent real storage. */
const PSEUDO_FILESYSTEMS = new Set([
  'tmpfs', 'proc', 'sysfs', 'overlay', 'cgroup', 'cgroup2', 'devtmpfs', 'devpts',
  'ramfs', 'squashfs', 'mqueue', 'debugfs', 'tracefs', 'securityfs', 'pstore',
  'fusectl', 'configfs', 'autofs', 'rpc_pipefs', 'nsfs', 'bpf', 'pipefs',
  'sockfs', 'binfmt_misc', 'hugetlbfs', 'efivarfs',
]);

/**
 * Parse /proc/self/mountinfo, keeping only real filesystems.
 * Pseudo filesystems (default set) plus `extraExclude` are dropped; rows are
 * deduplicated by (source, mountpoint).
 * @param {string} text raw mountinfo content.
 * @param {string[]} [extraExclude]
 * @returns {Array<{source:string,mountpoint:string,fstype:string,root:string}>}
 */
export function parseMountinfo(text, extraExclude = []) {
  const exclude = new Set([...PSEUDO_FILESYSTEMS, ...(extraExclude ?? [])]);
  const seen = new Set();
  const out = [];
  for (const line of String(text).split('\n')) {
    const dash = line.indexOf(' - ');
    if (dash === -1) continue;
    const left = line.slice(0, dash).trim().split(/\s+/);
    const right = line.slice(dash + 3).trim().split(/\s+/);
    if (left.length < 5 || right.length < 2) continue;
    const mountpoint = left[4];
    const fstype = right[0];
    const source = right[1];
    if (exclude.has(fstype)) continue;
    const key = `${source}\u0000${mountpoint}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ source, mountpoint, fstype, root: left[3] });
  }
  return out;
}

/**
 * Parse `nvidia-smi --query-gpu=memory.used,memory.total --format=csv,noheader,nounits`
 * output ("usedMiB, totalMiB" per line). The ring shows the worst (highest) GPU.
 * @param {string} text
 * @returns {{status:'ok',percent:number,gpus:Array<{usedMiB:number,totalMiB:number,percent:number}>}|{status:'unavailable',reason:'empty'|'unparsable'}}
 */
export function parseNvidiaSmiOutput(text) {
  const gpus = [];
  for (const line of String(text).split('\n')) {
    const m = /^\s*(\d+)\s*,\s*(\d+)\s*$/.exec(line);
    if (m === null) continue;
    const usedMiB = Number(m[1]);
    const totalMiB = Number(m[2]);
    if (!(totalMiB > 0)) continue;
    gpus.push({ usedMiB, totalMiB, percent: (100 * usedMiB) / totalMiB });
  }
  if (gpus.length === 0) {
    return { status: 'unavailable', reason: String(text).trim() === '' ? 'empty' : 'unparsable' };
  }
  return { status: 'ok', percent: Math.max(...gpus.map((g) => g.percent)), gpus };
}

/**
 * Ring color band. <75 green, 75–94.9 yellow, >=95 red; null → 'none' (gray).
 * @param {number|null|undefined} percent
 * @returns {'green'|'yellow'|'red'|'none'}
 */
export function colorBand(percent) {
  if (percent === null || percent === undefined || !Number.isFinite(percent)) return 'none';
  if (percent >= 95) return 'red';
  if (percent >= 75) return 'yellow';
  return 'green';
}

/** Bytes → GB (1024³, `df -h` semantics), one decimal. */
export function formatGB(bytes) {
  if (!Number.isFinite(bytes)) return '—';
  return (bytes / 1024 ** 3).toFixed(1);
}

// --- Linux readers (host side) -------------------------------------------------

const NVIDIA_ARGS = ['--query-gpu=memory.used,memory.total', '--format=csv,noheader,nounits'];
const NVIDIA_TIMEOUT_MS = 2000;
const NVIDIA_BACKOFF_MS = 60_000;
const NVIDIA_ENOENT_PROBE_MS = 5 * 60_000;
const NVIDIA_FAIL_LIMIT = 3;

function readProc(path) {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return null;
  }
}

function readLoadavg() {
  const text = readProc('/proc/loadavg');
  if (text === null) return null;
  const nums = text.trim().split(/\s+/).slice(0, 3).map(Number);
  return nums.length === 3 && nums.every(Number.isFinite) ? nums : null;
}

/** df-style usage of one statfs result, in bytes and percent. */
function statfsUsage(mountpoint) {
  try {
    const s = statfsSync(mountpoint);
    const frsize = s.frsize > 0 ? s.frsize : 1;
    const totalBytes = s.blocks * frsize;
    const usedBytes = Math.max(0, s.blocks - s.bfree) * frsize;
    const availBytes = Math.max(0, s.bavail) * frsize;
    const denom = usedBytes + availBytes;
    const percent = totalBytes > 0 && denom > 0 ? (100 * usedBytes) / denom : 0;
    return { totalBytes, usedBytes, percent };
  } catch {
    return null;
  }
}

function execNvidiaSmi() {
  return new Promise((resolve) => {
    execFile('nvidia-smi', NVIDIA_ARGS, { timeout: NVIDIA_TIMEOUT_MS }, (error, stdout) => {
      if (error !== null) resolve({ error });
      else resolve({ stdout: String(stdout) });
    });
  });
}

function unavailable(reason) {
  return { status: 'unavailable', reason, percent: null, gpus: [] };
}

/**
 * Stateful collector. Call `sample()` on every tick; it is safe to await.
 * @param {{intervalMs:number,coreBusyThresholdPct:number,diskRefreshMs:number,excludeFilesystems:string[],metrics:{cpu:boolean,ram:boolean,vram:boolean,disk:boolean}}} config validated config.
 */
export function createCollector(config) {
  const state = {
    prevStat: null,
    lastPercent: null,
    nvidia: { inFlight: false, failCount: 0, nextProbeAt: 0, last: null },
    disk: { mounts: null, rows: null, percent: null, lastAt: 0 },
  };

  async function sampleVram(now) {
    if (config.metrics.vram === false) return unavailable('disabled');
    const nv = state.nvidia;
    if (nv.inFlight) return nv.last ?? unavailable('probe-in-flight');
    if (now < nv.nextProbeAt) return nv.last ?? unavailable('backoff');
    nv.inFlight = true;
    try {
      const result = await execNvidiaSmi();
      if (result.error === undefined) {
        const parsed = parseNvidiaSmiOutput(result.stdout);
        if (parsed.status === 'ok') {
          nv.failCount = 0;
          nv.nextProbeAt = 0;
          nv.last = parsed;
          return parsed;
        }
        nv.last = unavailable(parsed.reason);
      } else if (result.error.code === 'ENOENT') {
        nv.nextProbeAt = now + NVIDIA_ENOENT_PROBE_MS;
        nv.last = unavailable('not-found');
      } else {
        nv.failCount += 1;
        if (nv.failCount >= NVIDIA_FAIL_LIMIT) nv.nextProbeAt = now + NVIDIA_BACKOFF_MS;
        nv.last = unavailable('probe-failed');
      }
      return nv.last;
    } finally {
      nv.inFlight = false;
    }
  }

  function sampleDisk(now) {
    if (config.metrics.disk === false) {
      return { status: 'unavailable', reason: 'disabled', percent: null, mounts: [] };
    }
    const d = state.disk;
    if (d.rows === null || now - d.lastAt >= config.diskRefreshMs) {
      const text = readProc('/proc/self/mountinfo');
      const mounts = text === null ? [] : parseMountinfo(text, config.excludeFilesystems);
      const rows = [];
      for (const m of mounts) {
        const usage = statfsUsage(m.mountpoint);
        if (usage === null) continue;
        rows.push({ device: m.source, mountpoint: m.mountpoint, fstype: m.fstype, ...usage });
      }
      rows.sort((a, b) => b.percent - a.percent);
      d.mounts = mounts;
      d.rows = rows;
      d.percent = rows.length > 0 ? rows[0].percent : null;
      d.lastAt = now;
    }
    return { status: 'ok', percent: d.percent, mounts: d.rows ?? [] };
  }

  /**
   * Take one sample and build the snapshot. The first call only seeds the CPU
   * baseline (percent null → client shows "—").
   * @returns {Promise<object>} snapshot
   */
  async function sample() {
    const now = Date.now();

    // CPU
    let cpu;
    if (config.metrics.cpu === false) {
      cpu = { status: 'unavailable', reason: 'disabled', percent: null, busyCores: null, totalCores: 0, cores: [], loadavg: null, thresholdPct: config.coreBusyThresholdPct };
    } else {
      const text = readProc('/proc/stat');
      if (text === null) {
        cpu = { status: 'unavailable', reason: 'unreadable', percent: state.lastPercent, busyCores: null, totalCores: 0, cores: [], loadavg: null, thresholdPct: config.coreBusyThresholdPct };
      } else {
        const stat = parseProcStat(text);
        if (state.prevStat === null) {
          state.prevStat = stat;
          cpu = { status: 'pending', percent: null, busyCores: null, totalCores: stat.cores.length, cores: [], loadavg: readLoadavg(), thresholdPct: config.coreBusyThresholdPct };
        } else {
          const d = cpuDelta(state.prevStat, stat, state.lastPercent);
          state.prevStat = stat;
          state.lastPercent = d.percent;
          cpu = {
            status: 'ok',
            percent: d.percent,
            busyCores: busyCores(d.perCore, config.coreBusyThresholdPct),
            totalCores: stat.cores.length,
            cores: d.perCore,
            loadavg: readLoadavg(),
            thresholdPct: config.coreBusyThresholdPct,
          };
        }
      }
    }

    // RAM
    let ram;
    if (config.metrics.ram === false) {
      ram = { status: 'unavailable', reason: 'disabled', percent: null, totalKb: 0, usedKb: 0, freeKb: 0, sharedKb: 0, buffCacheKb: 0, availableKb: 0 };
    } else {
      const text = readProc('/proc/meminfo');
      if (text === null) {
        ram = { status: 'unavailable', reason: 'unreadable', percent: null, totalKb: 0, usedKb: 0, freeKb: 0, sharedKb: 0, buffCacheKb: 0, availableKb: 0 };
      } else {
        const info = parseMeminfo(text);
        const usedKb = memUsedKb(info);
        ram = {
          status: 'ok',
          percent: info.memTotalKb > 0 ? (100 * usedKb) / info.memTotalKb : null,
          totalKb: info.memTotalKb,
          usedKb,
          freeKb: info.memFreeKb,
          sharedKb: info.shmemKb,
          buffCacheKb: info.buffersKb + info.cachedKb,
          availableKb: info.memAvailableKb,
        };
      }
    }

    const vram = await sampleVram(now);
    const disk = sampleDisk(now);

    return {
      v: 1,
      t: now,
      intervalMs: config.intervalMs,
      cpu,
      ram,
      vram,
      disk,
    };
  }

  return { sample };
}