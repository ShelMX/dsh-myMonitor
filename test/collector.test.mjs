import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  parseProcStat,
  cpuDelta,
  busyCores,
  parseMeminfo,
  memUsedKb,
  parseMountinfo,
  parseNvidiaSmiOutput,
  colorBand,
  formatGB,
} from '../collector.js';

const fixture = (name) => readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'fixtures', name), 'utf8');

// --- parseProcStat -----------------------------------------------------------

test('parseProcStat parses aggregate and per-core lines, ignores others', () => {
  const stat = parseProcStat(fixture('proc_stat_a.txt'));
  // cpu: 1000 0 300 8000 200 10 20 30 → total 9560, steal included
  assert.equal(stat.total.user, 1000);
  assert.equal(stat.total.system, 300);
  assert.equal(stat.total.idle, 8000);
  assert.equal(stat.total.iowait, 200);
  assert.equal(stat.total.steal, 30);
  assert.equal(stat.total.total, 9560);
  assert.equal(stat.cores.length, 2);
  assert.equal(stat.cores[0].name, 'cpu0');
  assert.equal(stat.cores[0].total, 4780);
  assert.equal(stat.cores[1].total, 4780);
});

test('parseProcStat excludes guest fields from the total', () => {
  const stat = parseProcStat('cpu  100 0 0 100 0 0 0 0 500 500\n');
  assert.equal(stat.total.total, 200);
});

test('cpuDelta computes percent from busy/total delta including steal time', () => {
  const a = parseProcStat(fixture('proc_stat_a.txt'));
  const b = parseProcStat(fixture('proc_stat_b.txt'));
  const d = cpuDelta(a, b);
  // Δtotal = 1000, Δidle(+iowait) = 250 → 75% busy (steal deltas count as busy)
  assert.ok(Math.abs(d.percent - 75) < 1e-9, `percent was ${d.percent}`);
  assert.equal(d.totalDelta, 1000);
  assert.equal(d.perCore.length, 2);
});

test('cpuDelta reuses the previous percent when total delta is zero', () => {
  const a = parseProcStat(fixture('proc_stat_a.txt'));
  const d = cpuDelta(a, a, 42);
  assert.equal(d.percent, 42);
  assert.equal(d.totalDelta, 0);
});

test('cpuDelta yields null percent on zero delta with no previous value', () => {
  const a = parseProcStat(fixture('proc_stat_a.txt'));
  const d = cpuDelta(a, a);
  assert.equal(d.percent, null);
});

test('busyCores counts cores at or above the threshold (inclusive)', () => {
  assert.equal(busyCores([49.9, 50, 50.1], 50), 2);
  assert.equal(busyCores([49.9, 50, 50.1], 49.9), 3);
  assert.equal(busyCores([], 50), 0);
  // null percents (zero core delta) are never busy
  assert.equal(busyCores([null, 100], 50), 1);
  // object form produced by cpuDelta
  const a = parseProcStat(fixture('proc_stat_a.txt'));
  const b = parseProcStat(fixture('proc_stat_b.txt'));
  const d = cpuDelta(a, b);
  assert.equal(busyCores(d.perCore, 50), 1); // cpu0 ≈ 79.2 busy, cpu1 ≈ 49.5 not
});

// --- parseMeminfo --------------------------------------------------------------

test('parseMeminfo extracts the six tracked fields', () => {
  const info = parseMeminfo(fixture('meminfo.txt'));
  assert.equal(info.memTotalKb, 16384000);
  assert.equal(info.memFreeKb, 2048000);
  assert.equal(info.memAvailableKb, 10240000);
  assert.equal(info.buffersKb, 512000);
  assert.equal(info.cachedKb, 4096000);
  assert.equal(info.shmemKb, 256000);
});

test('parseMeminfo tolerates missing fields (defaults to 0)', () => {
  const info = parseMeminfo(fixture('meminfo_partial.txt'));
  assert.equal(info.memTotalKb, 8192000);
  assert.equal(info.memFreeKb, 1024000);
  assert.equal(info.memAvailableKb, 0);
  assert.equal(info.buffersKb, 0);
  assert.equal(info.cachedKb, 0);
  assert.equal(info.shmemKb, 0);
});

test('memUsedKb is MemTotal minus MemAvailable (cache not counted as used)', () => {
  const info = parseMeminfo(fixture('meminfo.txt'));
  assert.equal(memUsedKb(info), 16384000 - 10240000);
});

// --- parseMountinfo ------------------------------------------------------------

test('parseMountinfo keeps real filesystems and filters pseudo ones', () => {
  const mounts = parseMountinfo(fixture('mountinfo.txt'));
  const points = mounts.map((m) => m.mountpoint);
  assert.ok(points.includes('/'));
  assert.ok(points.includes('/home'));
  assert.ok(points.includes('/mnt/data'));
  assert.ok(points.includes('/mnt/dup'));
  for (const pseudo of ['/dev/shm', '/proc', '/sys', '/sys/fs/cgroup', '/dev/pts']) {
    assert.ok(!points.includes(pseudo), `pseudo-fs ${pseudo} must be filtered`);
  }
  for (const m of mounts) {
    assert.ok(!['tmpfs', 'proc', 'sysfs', 'overlay', 'cgroup2', 'devpts'].includes(m.fstype));
  }
});

test('parseMountinfo dedupes by (source, mountpoint)', () => {
  const mounts = parseMountinfo(fixture('mountinfo.txt'));
  const dupRows = mounts.filter((m) => m.mountpoint === '/mnt/dup');
  assert.equal(dupRows.length, 1);
  // same source with different mountpoints is kept twice
  const sdb1 = mounts.filter((m) => m.source === '/dev/sdb1');
  assert.equal(sdb1.length, 2);
});

test('parseMountinfo honors extra exclusions', () => {
  const mounts = parseMountinfo(fixture('mountinfo.txt'), ['ext4']);
  assert.equal(mounts.length, 0);
});

// --- parseNvidiaSmiOutput ---------------------------------------------------------

test('parseNvidiaSmiOutput parses one GPU', () => {
  const r = parseNvidiaSmiOutput(fixture('nvidia_smi_ok.txt'));
  assert.equal(r.status, 'ok');
  assert.equal(r.gpus.length, 1);
  assert.equal(r.gpus[0].usedMiB, 1234);
  assert.equal(r.gpus[0].totalMiB, 8192);
  assert.ok(Math.abs(r.gpus[0].percent - (1234 / 8192) * 100) < 1e-9);
  assert.ok(Math.abs(r.percent - r.gpus[0].percent) < 1e-9);
});

test('parseNvidiaSmiOutput reports empty output as unavailable', () => {
  const r = parseNvidiaSmiOutput(fixture('nvidia_smi_empty.txt'));
  assert.equal(r.status, 'unavailable');
  assert.equal(r.reason, 'empty');
});

test('parseNvidiaSmiOutput reports garbage as unavailable', () => {
  const r = parseNvidiaSmiOutput(fixture('nvidia_smi_garbage.txt'));
  assert.equal(r.status, 'unavailable');
  assert.equal(r.reason, 'unparsable');
});

test('parseNvidiaSmiOutput picks the worst GPU of two', () => {
  const r = parseNvidiaSmiOutput(fixture('nvidia_smi_two.txt'));
  assert.equal(r.status, 'ok');
  assert.equal(r.gpus.length, 2);
  const worst = Math.max(1000 / 8192, 6000 / 8192) * 100;
  assert.ok(Math.abs(r.percent - worst) < 1e-9);
});

// --- colorBand / formatGB ----------------------------------------------------------

test('colorBand thresholds: <75 green, 75–94.9 yellow, >=95 red', () => {
  assert.equal(colorBand(0), 'green');
  assert.equal(colorBand(74.9), 'green');
  assert.equal(colorBand(75), 'yellow');
  assert.equal(colorBand(94.9), 'yellow');
  assert.equal(colorBand(95), 'red');
  assert.equal(colorBand(100), 'red');
  assert.equal(colorBand(null), 'none');
  assert.equal(colorBand(undefined), 'none');
});

test('formatGB converts bytes to GB (1024^3) with one decimal', () => {
  assert.equal(formatGB(0), '0.0');
  assert.equal(formatGB(1024 ** 3), '1.0');
  assert.equal(formatGB(1024 ** 3 / 2), '0.5');
  assert.equal(formatGB(1536 * 1024 ** 2), '1.5');
  assert.equal(formatGB(5 * 1024 ** 3), '5.0');
});