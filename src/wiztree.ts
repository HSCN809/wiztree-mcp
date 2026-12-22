import { execFile, spawn } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { WizTreeRecord } from './types.js';
import { createPathFilter } from './utils.js';

export interface ScanControl {
  rescan?: boolean;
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
    try {
      process.kill(Number(pid), 0);
    } catch (err: any) {
      if (err.code === 'ESRCH') removeFile(path.join(os.tmpdir(), name));
    }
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
      scan = await this.getScan(target, options, (scanned) => scanned === target);
      await this.readScan(scan, target, options, onRecord);
    }

    return { scannedAt: scan.startedAt.toISOString() };
  }

  /** Whether Windows records last access dates; without that they must not be used as evidence. */
  public isLastAccessTracked(): Promise<boolean> {
    return new Promise((resolve) => {
      execFile(
        // Full path: a bare name could run a reg.exe planted in the working directory.
        path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'reg.exe'),
        ['query', 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\FileSystem', '/v', 'NtfsDisableLastAccessUpdate'],
        { windowsHide: true },
        (err, stdout) => {
          const value = /0x([0-9a-f]+)/i.exec(stdout)?.[1];
          // The lowest bit is set when updates are disabled, by the user or by Windows.
          resolve(!err && value !== undefined && parseInt(value, 16) % 2 === 0);
        }
      );
    });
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
  }

  public async shutdown(): Promise<void> {
    this.running?.controller.abort(new Error('Server is shutting down'));
    await this.running?.done.catch(() => {});
    for (const scan of [...this.scans]) this.dropScan(scan);
  }

  private async getScan(
    target: string,
    { rescan, signal }: ScanControl,
    isUsable: (scanned: string) => boolean
  ): Promise<CompletedScan> {
    while (true) {
      signal?.throwIfAborted();

      const saved = this.scans.find((s) => isUsable(s.target) && fs.existsSync(s.file));
      if (saved && !rescan) return saved;

      if (!this.running) this.running = this.startScan(target);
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
        if (running.waiters === 0) running.controller.abort(new Error('Scan was cancelled'));
      }
    }
  }

  private startScan(target: string): RunningScan {
    const controller = new AbortController();
    return { target, controller, waiters: 0, done: this.exportCsv(target, controller) };
  }

  private async exportCsv(target: string, controller: AbortController): Promise<CompletedScan> {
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
      await this.runProcess(
        [target, `/export=${file}`, '/sortby=1', '/exportfiles=1', '/exportfolders=1', '/exportalldates=1'],
        controller.signal
      );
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
        attributes,
        files: Number(cols[4]) || 0,
        folders: Number(cols[5]) || 0,
        isFolder,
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
