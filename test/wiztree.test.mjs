import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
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
const NO_DATE = '1899.12.30 02:00:00';
const folder = (name, size, files, folders, extra = '') =>
  `"${name}",${size},${size + 1},${OLD},16,${files},${folders},${extra ? NO_DATE : OLD},${extra ? NO_DATE : OLD}${extra}`;
const file = (name, size, accessed = OLD, modified = OLD) =>
  `"${name}",${size},${size + 1},${modified},32,0,0,${accessed},2019.01.01 10:00:00`;
const CSV = [
  '\uFEFFTarafından üretildi WizTree 4.32 22.12.2026',
  'Dosya Adı,Boyut,Ayrılan,Değiştirme Tarihi,Öznitellikler,Dosya,Klasör,LASTACCESSDATE,CREATEDDATE,DRIVECAPACITY,FREESPACE,USEDSPACE,RESERVEDSPACE',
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
  service.exePath = 'WizTree64.exe';
  service.assertFolder = () => {};
  service.isLastAccessTracked = async () => true;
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

  assert.equal(top.totalMatches.count, 4);
  assert.equal(top.notShown.count, 2);
  assert.equal(top.notShown.sizeBytes, 100 * MB);
  assert.equal(top.files[0].allocatedBytes, 400 * MB + 1);

  const stats = await handleExtensionStats(service, 'C:', 2);
  assert.equal(stats.totalFiles.count, 6);
  assert.equal(stats.notShown.extensionCount, 4);
  const allStats = await handleExtensionStats(service, 'C:');
  assert.equal(allStats.extensions.at(-1).extension, '[no_extension]');

  const stale = await handleStaleFiles(service, 'C:\\Users', 100);
  assert.equal(stale.totalMatches.count, 2);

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

test('a fast scan waits for the administrator process and keeps the whole drive', async () => {
  let elevated;
  service.listWizTreePids = async () => (elevated ? [1, elevated.pid] : [1]);
  service.runProcess = async (args) => {
    started.push(args);
    const target = args[1].slice('/export='.length);
    const code = `setTimeout(()=>require('fs').writeFileSync(process.argv[1],process.argv[2]),300)`;
    elevated = spawn(process.execPath, ['-e', code, target, CSV]);
  };
  const abort = new AbortController();
  const cancelled = handleDrillDown(service, 'C:\\Users', 1, 20, { fastScan: true, signal: abort.signal });
  await tick();
  abort.abort();
  await assert.rejects(cancelled, { name: 'AbortError' });

  // The scan cannot be stopped, so the next request takes over its result.
  assert.ok((await handleDrillDown(service, 'C:\\Users')).items.length > 0);
  assert.ok((await handleOverview(service, 'C:')).topRootFolders.length > 0);
  assert.equal(started.length, 1);
  assert.equal(started[0][0], 'C:');
  assert.ok(started[0].includes('/admin=1'));
  assert.ok(service.getSavedScanTime('C:'));
});

test('a declined administrator prompt is reported and a normal scan still works', async () => {
  const normal = service.runProcess;
  service.listWizTreePids = async () => [1];
  service.runProcess = async () => {};
  await assert.rejects(handleDrillDown(service, 'C:\\', 1, 20, { fastScan: true }), /prompt was declined/);
  service.runProcess = normal;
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

const recent = new Date(Date.now() - 86400000).toISOString().slice(0, 10).replaceAll('-', '.') + ' 10:00:00';
const csvOf = (...rows) => [...CSV.split('\r\n').slice(0, 2), ...rows].join('\r\n');

test('a file counts as stale only when both dates are old', async () => {
  respond = async () =>
    csvOf(
      folder('C:\\', 900 * MB, 4, 0, ',1,1,1,0'),
      file('C:\\old.bin', 200 * MB),
      file('C:\\opened.bin', 200 * MB, recent),
      file('C:\\edited.bin', 200 * MB, OLD, recent),
      file('C:\\nodate.bin', 200 * MB, NO_DATE),
    );
  const tracked = await handleStaleFiles(service, 'C:\\');
  assert.deepEqual(tracked.files.map((f) => f.path), ['C:\\old.bin', 'C:\\nodate.bin']);
  assert.equal(tracked.files[0].created, '2019.01.01 10:00:00');
  assert.equal(tracked.files[1].lastAccessed, undefined);

  service.isLastAccessTracked = async () => false;
  const untracked = await handleStaleFiles(service, 'C:\\');
  assert.equal(untracked.totalMatches.count, 3);
  assert.match(untracked.staleBasedOn, /modified date only/);

  const excluded = await handleStaleFiles(service, 'C:\\', 100, 90, 25, '*opened*');
  assert.equal(excluded.totalMatches.count, 2);
});

test('clutter hunt reports evidence, counts everything once and gives no verdict', async () => {
  respond = async () =>
    csvOf(
      folder('C:\\', 900 * MB, 30000, 9, ',1,1,1,0'),
      folder('C:\\app\\', 300 * MB, 9000, 3),
      folder('C:\\app\\node_modules\\', 200 * MB, 8000, 2),
      folder('C:\\app\\node_modules\\x\\dist\\', 90 * MB, 6000, 0),
      folder('C:\\app\\dist\\', 50 * MB, 10, 0),
      folder('C:\\photos\\', 500 * MB, 7000, 1),
      folder('C:\\photos\\2020\\', 400 * MB, 6000, 0),
      folder('C:\\distance\\', 40 * MB, 10, 0),
    );
  const res = await handleClutterHunt(service, 'C:\\', 20, 2);
  assert.equal(res.totalMatches.count, 3);
  assert.equal(res.totalMatches.sizeBytes, 750 * MB);
  assert.equal(res.notShown.sizeBytes, 50 * MB);
  assert.equal(res.byCategory.build_artifact.count, 1);
  assert.deepEqual(res.candidates.map((c) => [c.path, c.matchedBy]), [
    ['C:\\photos\\', '5000+ files in under 1 GB'],
    ['C:\\app\\node_modules\\', 'folder name node_modules'],
  ]);
  assert.ok(!('lastAccessed' in res.candidates[0]), 'scanning changes the access date of folders');
  assert.doesNotMatch(JSON.stringify(res), /rebuildable|guidance|safe/i);

  const excluded = await handleClutterHunt(service, 'C:\\', 20, 30, '*\\node_modules\\*|*\\photos\\*');
  assert.deepEqual(excluded.candidates.map((c) => c.path), ['C:\\app\\dist\\']);
});

test('nearby files are listed next to a candidate folder', async (t) => {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'wiztree-nearby-'));
  t.after(() => fs.rmSync(project, { recursive: true }));
  fs.writeFileSync(path.join(project, 'package.json'), '');
  fs.mkdirSync(path.join(project, 'node_modules'));
  respond = async () => csvOf(folder(`${project}\\`, 90 * MB, 9, 1), folder(`${project}\\node_modules\\`, 90 * MB, 9, 0));
  const res = await handleClutterHunt(service, project);
  assert.deepEqual(res.candidates[0].nearbyFiles, ['package.json']);
});

test('only existing folders on local drives are scanned', async () => {
  delete service.assertFolder;
  for (const bad of ['\\\\server\\share', '//server/share', '/export=C:\\x', 'Users', 'C:Users', '\\\\?\\C:\\Users', '']) {
    await assert.rejects(handleDrillDown(service, bad), /not a full path on a local drive/, bad);
  }
  await assert.rejects(handleDrillDown(service, path.join(os.tmpdir(), 'no-such-folder')), /Folder not found/);
  await assert.rejects(handleDrillDown(service, process.execPath), /Not a folder|Folder not found/);
  await assert.rejects(handleOverview(service, 'C:\\Users'), /not a drive letter/);
  assert.deepEqual(started, []);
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
  for (let i = 0; i < 5000; i++) largest.add({ sizeBytes: (i * 7919) % 5000, allocatedBytes: 0 });
  assert.deepEqual(largest.toArray().map((i) => i.sizeBytes), [4999, 4998, 4997]);
  assert.equal(largest.notShown().count, 4997);
});
