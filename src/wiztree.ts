import { spawn } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { WizTreeRecord, DriveSummary } from './types.js';
import { parseCsvLine, formatBytes } from './utils.js';

export interface WizTreeScanOptions {
  targetPath: string;
  admin?: boolean;
  filter?: string;
  filterExclude?: string;
  exportFiles?: boolean;
  exportFolders?: boolean;
  maxDepth?: number;
  sortBy?: 0 | 1 | 2 | 3; // 0=name, 1=size desc, 2=allocated desc, 3=modified desc
  timeoutMs?: number;
}

export class WizTreeService {
  private exePath: string | null = null;

  constructor() {
    this.exePath = this.resolveWizTreePath();
  }

  public getExecutablePath(): string | null {
    return this.exePath;
  }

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

  public async scan(options: WizTreeScanOptions): Promise<WizTreeRecord[]> {
    if (!this.exePath) {
      throw new Error(
        'WizTree executable not found! Please install WizTree or set the WIZTREE_EXE environment variable.'
      );
    }

    const tempExportFile = path.join(
      os.tmpdir(),
      `wiztree_${Date.now()}_${Math.random().toString(36).substring(2, 8)}.csv`
    );

    // Normalize path for Windows CLI (avoid trailing backslash quote escaping)
    let cleanPath = options.targetPath.trim();
    if (/^[A-Za-z]:[\\/]*$/.test(cleanPath)) {
      cleanPath = cleanPath[0].toUpperCase() + ':';
    } else if (cleanPath.endsWith('\\') && !cleanPath.endsWith(':\\')) {
      cleanPath = cleanPath.slice(0, -1);
    }

    const args: string[] = [
      cleanPath,
      `/export=${tempExportFile}`,
      `/sortby=${options.sortBy ?? 1}`,
    ];

    if (options.admin !== undefined) {
      args.push(`/admin=${options.admin ? '1' : '0'}`);
    }
    if (options.exportFiles !== undefined) {
      args.push(`/exportfiles=${options.exportFiles ? '1' : '0'}`);
    }
    if (options.exportFolders !== undefined) {
      args.push(`/exportfolders=${options.exportFolders ? '1' : '0'}`);
    }
    if (options.maxDepth !== undefined && options.maxDepth >= 0) {
      args.push(`/exportmaxdepth=${options.maxDepth}`);
    }
    if (options.filter) {
      args.push(`/filter=${options.filter}`);
    }
    if (options.filterExclude) {
      args.push(`/filterexclude=${options.filterExclude}`);
    }

    try {
      // Without admin rights WizTree cannot read the MFT and walks folders; a full C: scan takes minutes.
      await this.runProcess(this.exePath, args, options.timeoutMs || 600000);
      return await this.parseExportCsv(tempExportFile);
    } finally {
      // Clean up temp CSV file immediately
      if (fs.existsSync(tempExportFile)) {
        try {
          fs.unlinkSync(tempExportFile);
        } catch {
          // Ignore cleanup errors
        }
      }
    }
  }

  private runProcess(exe: string, args: string[], timeoutMs: number): Promise<void> {
    return new Promise((resolve, reject) => {
      const proc = spawn(exe, args, {
        windowsHide: true,
        stdio: 'ignore',
      });

      const timer = setTimeout(() => {
        try {
          proc.kill();
        } catch {
          // ignore
        }
        reject(new Error(`WizTree execution timed out after ${timeoutMs}ms`));
      }, timeoutMs);

      proc.on('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });

      proc.on('close', (code, signal) => {
        clearTimeout(timer);
        if (code === 0) {
          resolve();
        } else if (code === null) {
          reject(new Error(`WizTree was terminated by signal ${signal}`));
        } else {
          reject(new Error(`WizTree exited with error code ${code}`));
        }
      });
    });
  }

  private async parseExportCsv(filePath: string): Promise<WizTreeRecord[]> {
    let retries = 15;
    while (!fs.existsSync(filePath) && retries > 0) {
      await new Promise((r) => setTimeout(r, 100));
      retries--;
    }

    if (!fs.existsSync(filePath)) {
      throw new Error(`WizTree finished but did not produce the CSV export: ${filePath}`);
    }

    const content = fs.readFileSync(filePath, 'utf-8');
    const lines = content.split(/\r?\n/);
    const records: WizTreeRecord[] = [];

    let headerSkipped = false;

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;

      // Banner and column header come before any data; data paths may contain "WizTree" too.
      if (!headerSkipped) {
        if (
          line.startsWith('Tarafından') ||
          line.startsWith('Generated by') ||
          line.toLowerCase().includes('wiztree')
        ) {
          continue;
        }
        headerSkipped = true;
        continue;
      }

      const cols = parseCsvLine(line);
      if (cols.length < 5) continue;

      const fileName = cols[0];
      const sizeBytes = parseInt(cols[1] || '0', 10);
      const allocatedBytes = parseInt(cols[2] || '0', 10);
      const modified = cols[3] || '';
      const attributes = parseInt(cols[4] || '0', 10);
      const files = parseInt(cols[5] || '0', 10);
      const folders = parseInt(cols[6] || '0', 10);

      const isFolder = fileName.endsWith('\\') || (attributes & 16) !== 0;

      const record: WizTreeRecord = {
        fileName,
        sizeBytes: isNaN(sizeBytes) ? 0 : sizeBytes,
        allocatedBytes: isNaN(allocatedBytes) ? 0 : allocatedBytes,
        modified,
        attributes: isNaN(attributes) ? 0 : attributes,
        files: isNaN(files) ? 0 : files,
        folders: isNaN(folders) ? 0 : folders,
        isFolder,
      };

      if (cols.length >= 10) {
        const cap = parseInt(cols[7] || '0', 10);
        const free = parseInt(cols[8] || '0', 10);
        const used = parseInt(cols[9] || '0', 10);
        if (!isNaN(cap) && cap > 0) record.driveCapacity = cap;
        if (!isNaN(free)) record.freeSpace = free;
        if (!isNaN(used)) record.usedSpace = used;
      }

      records.push(record);
    }

    return records;
  }
}
