import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { removeOrphanedExports, WizTreeService } from '../node_modules/.cache/test/wiztree.js';
import { createPathFilter, LargestItems } from '../node_modules/.cache/test/utils.js';
import { handleOverview } from '../node_modules/.cache/test/tools/overview.js';
import { handleDrillDown } from '../node_modules/.cache/test/tools/drill_down.js';
import { handleTopFiles } from '../node_modules/.cache/test/tools/top_files.js';
import { handleExtensionStats } from '../node_modules/.cache/test/tools/extension_stats.js';
import { handleStaleFiles } from '../node_modules/.cache/test/tools/stale_files.js';
import { handleClutterHunt } from '../node_modules/.cache/test/tools/clutter_hunt.js';

const MB = 1024 * 1024;
const OLD = '2020.01.01 10:00:00';
const folder = (name, size, files, folders, extra = '') => `"${name}",${size},${size},${OLD},16,${files},${folders}${extra}`;
const file = (name, size) => `"${name}",${size},${size},${OLD},32,0,0`;
const CSV = [
  '\uFEFFTarafından üretildi WizTree 4.32 22.12.2026',
  'Dosya Adı,Boyut,Ayrılan,Değiştirme Tarihi,Öznitellikler,Dosya,Klasör,DRIVECAPACITY,FREESPACE,USEDSPACE,RESERVEDSPACE',
  folder('C:\\', 700 * MB, 6, 4, `,${1000 * MB},${300 * MB},${700 * MB},0`),
  file('C:\\noext.', 1),
  folder('C:\\Users\\', 600 * MB, 5, 3),
  file('C:\\Users\\a, b.iso', 50 * MB),
  folder('C:\\Users\\Downloads\\', 450 * MB, 2, 0),
  file('C:\\Users\\Downloads\\setup.exe', 400 * MB),
  file('C:\\Users\\Downloads\\WizTree.zip', 50 * MB),
  folder('C:\\Users\\node_modules\\', 100 * MB, 1, 0),
  file('C:\\Users\\node_modules\\x.js', 100 * MB),
  folder('C:\\Users2\\', 100 * MB, 1, 0),
  file('C:\\Users2\\movie.mp4', 100 * MB),
  '',
].join('\r\n');

let service;
let started; // targets handed to WizTree
let files;
let respond;

beforeEach(() => {
  started = [];
  files = [];
  respond = async () => CSV;
  service = new WizTreeService();
  service.runProcess = async (args, signal) => {
    const exportFile = args[1].slice('/export='.length);
    started.push(args[0]);
    files.push(exportFile);
    fs.writeFileSync(exportFile, 'partial');
    fs.writeFileSync(exportFile, await respond(args[0], signal));
  };
});

afterEach(() => service.shutdown());

const untilAborted = (_target, signal) =>
  new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
const tick = () => new Promise((r) => setTimeout(r, 20));

test('all tools share one scan, subfolders included', async () => {
  const overview = await handleOverview(service, 'c:\\');
  assert.equal(overview.drive.capacityBytes, 1000 * MB);
  assert.deepEqual(overview.topRootFolders.map((f) => f.folder), ['C:\\Users\\', 'C:\\Users2\\']);

  const drill = await handleDrillDown(service, 'c:/users/');
  assert.equal(drill.parentFolder, 'C:\\Users\\');
  assert.deepEqual(drill.items.map((i) => i.name), [
    'C:\\Users\\Downloads\\',
    'C:\\Users\\node_modules\\',
    'C:\\Users\\a, b.iso',
  ]);
  const deep = await handleDrillDown(service, 'C:\\Users', 2, 2);
  assert.deepEqual(deep.items.map((i) => i.name), ['C:\\Users\\Downloads\\', 'C:\\Users\\Downloads\\setup.exe']);

  const top = await handleTopFiles(service, 'C:\\', 50, undefined, '*.js', 2);
  assert.deepEqual(top.files.map((f) => f.path), ['C:\\Users\\Downloads\\setup.exe', 'C:\\Users2\\movie.mp4']);

  const stats = await handleExtensionStats(service, 'C:');
  assert.equal(stats.totalFilesScanned, 6);
  assert.equal(stats.extensions.at(-1).extension, '[no_extension]');

  const stale = await handleStaleFiles(service, 'C:\\Users', 100);
  assert.equal(stale.staleCount, 2);

  const clutter = await handleClutterHunt(service, 'C:\\Users');
  assert.deepEqual(clutter.candidates.map((c) => c.category), ['installer_leftover', 'node_modules']);

  assert.deepEqual(started, ['C:']);
  assert.equal(clutter.scannedAt, overview.scannedAt);
  await service.shutdown();
  assert.ok(!fs.existsSync(files[0]));
});

test('rescan replaces the saved scan', async () => {
  await handleDrillDown(service, 'C:\\');
  await handleDrillDown(service, 'C:\\', 1, 20, { rescan: true });
  assert.equal(started.length, 2);
  assert.ok(!fs.existsSync(files[0]));
});

test('the saved scan is deleted after ten minutes', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  await handleDrillDown(service, 'C:\\');
  t.mock.timers.tick(10 * 60 * 1000 - 1);
  assert.ok(fs.existsSync(files[0]));
  t.mock.timers.tick(1);
  assert.ok(!fs.existsSync(files[0]));
});

test('a folder missing from the parent scan is scanned directly', async () => {
  await handleDrillDown(service, 'C:\\');
  const res = await handleDrillDown(service, 'C:\\Link');
  assert.deepEqual(started, ['C:', 'C:\\Link']);
  assert.equal(res.items.length, 0);
});

test('requests during a scan wait for it instead of starting another', async () => {
  let release;
  let active = 0;
  respond = async () => {
    assert.equal(++active, 1, 'only one scan may run at a time');
    await new Promise((r) => (release = r));
    active--;
    return CSV;
  };
  const a = handleDrillDown(service, 'C:\\');
  const b = handleDrillDown(service, 'C:\\Users');
  const other = handleDrillDown(service, 'D:\\');
  await tick();
  release();
  await Promise.all([a, b]);
  await tick();
  release();
  await other;
  assert.deepEqual(started, ['C:', 'D:']);
});

test('a scan stops only when every request waiting for it is cancelled', async () => {
  respond = untilAborted;
  const first = new AbortController();
  const second = new AbortController();
  const a = handleDrillDown(service, 'C:\\', 1, 20, { signal: first.signal });
  const b = handleDrillDown(service, 'C:\\Users', 1, 20, { signal: second.signal });
  const bFails = assert.rejects(b, { name: 'AbortError' });
  first.abort();
  await assert.rejects(a, { name: 'AbortError' });
  await tick();
  assert.ok(fs.existsSync(files[0]), 'the second request still needs the scan');
  second.abort();
  await bFails;
  await tick();
  assert.ok(!fs.existsSync(files[0]), 'the partial export is deleted');

  respond = async () => CSV;
  assert.ok((await handleDrillDown(service, 'C:\\')).items.length > 0);
});

test('a failed scan is reported and leaves no file', async () => {
  respond = async () => {
    throw new Error('WizTree exited with error code 5');
  };
  await assert.rejects(handleDrillDown(service, 'C:\\'), /error code 5/);
  assert.ok(!fs.existsSync(files[0]));
});

test('exports of dead servers are deleted, others are kept', () => {
  const deadPid = spawnSync(process.execPath, ['-e', '']).pid;
  const dead = path.join(os.tmpdir(), `wiztree-mcp_${deadPid}_test1.csv`);
  const live = path.join(os.tmpdir(), `wiztree-mcp_${process.pid}_test1.csv`);
  fs.writeFileSync(dead, '');
  fs.writeFileSync(live, '');
  removeOrphanedExports();
  const left = [fs.existsSync(dead), fs.existsSync(live)];
  fs.rmSync(live);
  assert.deepEqual(left, [false, true]);
});

// Expected values were recorded from WizTree 4.32 /filter.
test('path filter follows WizTree rules', () => {
  const names = ['my.iso.bak', 'a, b .iso', 'noext.', 'B.ISO', 'a.iso', 'a22.dat', 'a1.dat', 'sub\\movie.mp4'];
  const cases = {
    '*.iso': ['a, b .iso', 'B.ISO', 'a.iso'],
    iso: ['my.iso.bak', 'a, b .iso', 'B.ISO', 'a.iso'],
    'a?.dat': ['a1.dat'],
    'a.iso': ['a.iso'],
    'sub\\*': ['sub\\movie.mp4'],
    '*.iso;*.mp4': [],
    '*.': ['noext.'],
    'a, b*': ['a, b .iso'],
    ' *.iso | *.mp4 ': ['a, b .iso', 'B.ISO', 'a.iso', 'sub\\movie.mp4'],
    'a[1].dat': [],
  };
  for (const [filter, expected] of Object.entries(cases)) {
    const matches = createPathFilter(filter);
    assert.deepEqual(names.filter((n) => matches(`D:\\x\\${n}`)), expected, filter);
  }
});

test('LargestItems keeps the largest of many', () => {
  const largest = new LargestItems(3);
  for (let i = 0; i < 5000; i++) largest.add({ sizeBytes: (i * 7919) % 5000 });
  assert.deepEqual(largest.toArray().map((i) => i.sizeBytes), [4999, 4998, 4997]);
});
