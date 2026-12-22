import { execFile, spawn } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { WizTreeRecord } from './types.js';
import { createPathFilter } from './utils.js';

export interface ScanControl {
  rescan?: boolean;
  fastScan?: boolean; // reads the drive's file table as administrator, behind a Windows prompt
  signal?: AbortSignal;
}

export interface WizTreeScanOptions extends ScanControl {
  targetPath: string;
  filter?: string;
  filterExclude?: string;
  maxDepth?: number; // 0 or undefined = unlimited
}

interface CompletedScan {
  target: string;
  file: string;
  startedAt: Date;
}

interface RunningScan {
  target: string;
  controller: AbortController;
  waiters: number;
  canStop: boolean;
  done: Promise<CompletedScan>;
}

// Without admin rights WizTree cannot read the MFT and walks folders; a full C: scan takes minutes.
const SCAN_TIMEOUT_MS = 10 * 60 * 1000;
const REUSE_MS = 10 * 60 * 1000;

function normalizeTarget(targetPath: string): string {
  if (!/^\s*[a-z]:([\\/]|\s*$)/i.test(targetPath)) {
    throw new Error(
      `"${targetPath}" is not a full path on a local drive, such as "C:\\Users". Network paths are not supported.`
    );
  }
  const target = path.win32.normalize(targetPath.trim()).replace(/\\+$/, '');
  // A trailing backslash would escape the closing quote on the WizTree command line.
  return /^[a-z]:\.?$/i.test(target) ? target[0].toUpperCase() + ':' : target;
}

// WizTree writes 1899.12.30 when it has no date.
function parseDate(value: string | undefined): string | undefined {
  return value && !value.startsWith('1899') ? value : undefined;
}

/** Runs a program from System32 by full path; a bare name could run a file planted in the working directory. */
export function runSystemTool(name: string, args: string[], signal?: AbortSignal): Promise<string> {
  const exe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', name);
  return new Promise((resolve, reject) => {
    execFile(exe, args, { windowsHide: true, signal }, (err, stdout) => (err ? reject(err) : resolve(stdout)));
  });
}

function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err: any) {
    return err.code !== 'ESRCH'; // EPERM: running as administrator
  }
}

function covers(scanned: string, target: string): boolean {
  return `${target}\\`.toLowerCase().startsWith(`${scanned}\\`.toLowerCase());
}

function removeFile(file: string): void {
  try {
    fs.rmSync(file, { force: true, maxRetries: 5, retryDelay: 100 });
  } catch {
    // A locked file is removed by removeOrphanedExports on a later start.
  }
}

function orAborted<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason);
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort));
  });
}

/** Deletes exports left by servers that were killed before they could clean up. */
export function removeOrphanedExports(): void {
  for (const name of fs.readdirSync(os.tmpdir())) {
    const pid = /^wiztree-mcp_(\d+)_\w+\.csv$/.exec(name)?.[1];
    if (!pid) continue;
    if (!isRunning(Number(pid))) removeFile(path.join(os.tmpdir(), name));
  }
}

export class WizTreeService {
  private exePath: string | null = null;
  private scans: CompletedScan[] = []; // newest first
  private running: RunningScan | null = null;

  private resolveWizTreePath(): string | null {
    const pf = process.env.ProgramFiles || 'C:\\Program Files';
    const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
    const localApp = process.env.LOCALAPPDATA || '';

    const candidates = [
      process.env.WIZTREE_EXE,
      path.join(pf, 'WizTree', 'WizTree64.exe'),
      path.join(pf, 'WizTree', 'WizTree.exe'),
      path.join(pf86, 'WizTree', 'WizTree.exe'),
      path.join(localApp, 'Programs', 'WizTree', 'WizTree64.exe'),
    ].filter((p): p is string => Boolean(p));

    for (const p of candidates) {
      if (fs.existsSync(p)) {
        return p;
      }
    }
    return null;
  }

  /**
   * Streams the records below targetPath to onRecord; the target folder itself comes first.
   * One full export per target is kept for REUSE_MS and also serves requests for its subfolders.
   */
  public async scan(
    options: WizTreeScanOptions,
    onRecord: (record: WizTreeRecord) => void
  ): Promise<{ scannedAt: string }> {
    const target = normalizeTarget(options.targetPath);
    this.assertFolder(target);
    // Looked up again until found, so WizTree can be installed while the server runs.
    this.exePath ??= this.resolveWizTreePath();
    if (!this.exePath) {
      throw new Error(
        'WizTree is not installed. Install it from https://diskanalyzer.com/ or set the WIZTREE_EXE environment variable.'
      );
    }

    let scan = await this.getScan(target, options, (scanned) => covers(scanned, target));
    const found = await this.readScan(scan, target, options, onRecord);

    // A parent scan does not list folders behind junctions or folders created after it.
    if (!found && scan.target !== target) {
      scan = await this.getScan(target, { signal: options.signal }, (scanned) => scanned === target);
      await this.readScan(scan, target, options, onRecord);
    }

    return { scannedAt: scan.startedAt.toISOString() };
  }

  /** Whether Windows records last access dates; without that they must not be used as evidence. */
  public async isLastAccessTracked(): Promise<boolean> {
    const key = 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\FileSystem';
    const output = await runSystemTool('reg.exe', ['query', key, '/v', 'NtfsDisableLastAccessUpdate']).catch(() => '');
    const value = /0x([0-9a-f]+)/i.exec(output)?.[1];
    // The lowest bit is set when updates are disabled, by the user or by Windows.
    return value !== undefined && parseInt(value, 16) % 2 === 0;
  }

  /** When the scan that a request for this drive would reuse was made. */
  public getSavedScanTime(drive: string): string | undefined {
    return this.scans.find((s) => s.target === drive)?.startedAt.toISOString();
  }

  private assertFolder(target: string): void {
    let stats: fs.Stats;
    try {
      stats = fs.statSync(`${target}\\`);
    } catch (err: any) {
      if (err.code === 'ENOENT') throw new Error(`Folder not found: ${target}`);
      if (err.code === 'ENOTDIR') throw new Error(`Not a folder: ${target}`);
      return; // Windows may refuse access here to folders that WizTree can still list.
    }
    if (!stats.isDirectory()) throw new Error(`Not a folder: ${target}`);

    let realPath = target;
    try {
      realPath = fs.realpathSync.native(`${target}\\`);
    } catch {
      // Some virtual drives cannot be resolved; they are not network shares.
    }
    if (realPath.startsWith('\\\\')) throw new Error(`${target} is on the network. Only local drives are supported.`);
  }

  public async shutdown(): Promise<void> {
    this.running?.controller.abort(new Error('Server is shutting down'));
    await this.running?.done.catch(() => {});
    for (const scan of [...this.scans]) this.dropScan(scan);
  }

  private async getScan(
    target: string,
    { rescan, fastScan, signal }: ScanControl,
    isUsable: (scanned: string) => boolean
  ): Promise<CompletedScan> {
    while (true) {
      signal?.throwIfAborted();

      const saved = this.scans.find((s) => isUsable(s.target) && fs.existsSync(s.file));
      if (saved && !rescan) return saved;

      // A fast scan reads the file table of the whole drive anyway, so all of it is kept.
      if (!this.running) this.running = this.startScan(fastScan ? target.slice(0, 2) : target, fastScan);
      const running = this.running;

      if (running.controller.signal.aborted || !isUsable(running.target)) {
        await orAborted(running.done.catch(() => {}), signal);
        continue;
      }

      running.waiters++;
      try {
        return await orAborted(running.done, signal);
      } finally {
        running.waiters--;
        if (running.waiters === 0 && running.canStop) running.controller.abort(new Error('Scan was cancelled'));
      }
    }
  }

  private startScan(target: string, fastScan = false): RunningScan {
    const controller = new AbortController();
    // Windows does not let this process stop WizTree once it runs as administrator, so a cancelled
    // fast scan finishes in the background and its result is kept.
    return { target, controller, waiters: 0, canStop: !fastScan, done: this.exportCsv(target, controller, fastScan) };
  }

  private async exportCsv(target: string, controller: AbortController, fastScan: boolean): Promise<CompletedScan> {
    const file = path.join(
      os.tmpdir(),
      `wiztree-mcp_${process.pid}_${Math.random().toString(36).substring(2, 10)}.csv`
    );
    const scan: CompletedScan = { target, file, startedAt: new Date() };
    const timer = setTimeout(
      () => controller.abort(new Error(`WizTree execution timed out after ${SCAN_TIMEOUT_MS}ms`)),
      SCAN_TIMEOUT_MS
    );

    try {
      const args = [target, `/export=${file}`, '/sortby=1', '/exportfiles=1', '/exportfolders=1', '/exportalldates=1'];
      if (fastScan) await this.runElevated([...args, '/admin=1'], file, controller.signal);
      else await this.runProcess(args, controller.signal);
      for (let retries = 15; !fs.existsSync(file) && retries > 0; retries--) {
        await new Promise((r) => setTimeout(r, 100));
      }
      if (!fs.existsSync(file)) {
        throw new Error(`WizTree finished but did not produce the CSV export: ${file}`);
      }
    } catch (err) {
      removeFile(file);
      throw err;
    } finally {
      clearTimeout(timer);
      this.running = null;
    }

    for (const old of this.scans.filter((s) => covers(target, s.target))) this.dropScan(old);
    this.scans.unshift(scan);
    setTimeout(() => this.dropScan(scan), REUSE_MS).unref();
    return scan;
  }

  private dropScan(scan: CompletedScan): void {
    this.scans = this.scans.filter((s) => s !== scan);
    removeFile(scan.file);
  }

  /** With /admin=1 WizTree restarts itself as administrator, and only the second process does the scan. */
  private async runElevated(args: string[], file: string, signal: AbortSignal): Promise<void> {
    const before = await this.listWizTreePids();
    await this.runProcess(args, signal);
    const elevated = (await this.listWizTreePids()).find((pid) => !before.includes(pid));

    if (elevated === undefined && !fs.existsSync(file)) {
      // WizTree reports a declined prompt only by exiting without a second process.
      throw new Error(
        'The fast scan did not start: the Windows administrator prompt was declined. Use fastScan=false for a normal scan.'
      );
    }
    while (elevated !== undefined && isRunning(elevated)) {
      signal.throwIfAborted();
      await new Promise((r) => setTimeout(r, 250));
    }
  }

  private async listWizTreePids(): Promise<number[]> {
    const output = await runSystemTool('tasklist.exe', ['/fi', 'imagename eq WizTree*', '/fo', 'csv', '/nh']);
    return [...output.matchAll(/^"[^"]+","(\d+)"/gm)].map((m) => Number(m[1]));
  }

  private runProcess(args: string[], signal: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
      const proc = spawn(this.exePath!, args, {
        windowsHide: true,
        stdio: 'ignore',
      });

      const kill = () => proc.kill();
      signal.addEventListener('abort', kill, { once: true });

      proc.on('error', reject);

      // Settles only after the process is gone, so its partial export can be deleted.
      proc.on('close', (code, exitSignal) => {
        signal.removeEventListener('abort', kill);
        if (signal.aborted) {
          reject(signal.reason);
        } else if (code === 0) {
          resolve();
        } else if (code === null) {
          reject(new Error(`WizTree was terminated by signal ${exitSignal}`));
        } else {
          reject(new Error(`WizTree exited with error code ${code}`));
        }
      });
    });
  }

  private async readScan(
    scan: CompletedScan,
    target: string,
    { maxDepth, filter, filterExclude, signal }: WizTreeScanOptions,
    onRecord: (record: WizTreeRecord) => void
  ): Promise<boolean> {
    const prefix = `"${target}\\`;
    const prefixLower = prefix.toLowerCase();
    const isIncluded = filter?.trim() ? createPathFilter(filter) : () => true;
    const isExcluded = filterExclude?.trim() ? createPathFilter(filterExclude) : () => false;
    let found = false;
    let columns: string[] = [];

    const readLine = (line: string) => {
      // The banner and the column header are the only unquoted lines. The first seven column names are localized.
      if (line[0] !== '"') {
        if (line.includes(',')) columns = line.trim().split(',').slice(1);
        return;
      }
      if (line.slice(0, prefix.length).toLowerCase() !== prefixLower) return;
      found = true;

      // Windows file names cannot contain a quote.
      const nameEnd = line.indexOf('",', 1);
      const rawName = line.slice(1, nameEnd);
      if (maxDepth) {
        const relative = rawName.slice(target.length + 1).replace(/\\$/, '');
        if (relative.split('\\').length > maxDepth) return;
      }

      const cols = line.slice(nameEnd + 2).trimEnd().split(',');
      const attributes = Number(cols[3]) || 0;
      const isFolder = rawName.endsWith('\\') || (attributes & 16) !== 0;
      if (!isFolder && !isIncluded(rawName)) return;
      const isTarget = rawName.length === target.length + 1;
      if (!isTarget && isExcluded(rawName)) return;
      const column = (name: string): string | undefined => cols[columns.indexOf(name)];

      const record: WizTreeRecord = {
        // WizTree writes a trailing dot for files without an extension.
        fileName: rawName.endsWith('.') ? rawName.slice(0, -1) : rawName,
        sizeBytes: Number(cols[0]) || 0,
        allocatedBytes: Number(cols[1]) || 0,
        modified: cols[2] || '',
        created: parseDate(column('CREATEDDATE')),
        accessed: parseDate(column('LASTACCESSDATE')),
        files: Number(cols[4]) || 0,
        folders: Number(cols[5]) || 0,
        isFolder,
        isSystem: (attributes & 4) !== 0,
      };

      if (isTarget) {
        record.driveCapacity = Number(column('DRIVECAPACITY')) || undefined;
        record.freeSpace = Number(column('FREESPACE')) || 0;
        record.usedSpace = Number(column('USEDSPACE')) || 0;
      }

      onRecord(record);
    };

    // Opened synchronously so that expiry cannot delete the file before the read starts.
    const stream = fs.createReadStream(scan.file, {
      fd: fs.openSync(scan.file, 'r'),
      encoding: 'utf-8',
      // Kept names are slices that hold their whole chunk in memory, so chunks stay small.
      highWaterMark: 64 * 1024,
      signal,
    });
    let rest = '';
    for await (const chunk of stream) {
      const lines = (rest + chunk).split('\n');
      rest = lines.pop()!;
      for (const line of lines) readLine(line);
    }
    if (rest) readLine(rest);

    return found;
  }
}
