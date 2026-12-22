import { ScanControl, WizTreeService } from '../wiztree.js';
import { WizTreeRecord } from '../types.js';
import { formatBytes, daysBetween } from '../utils.js';
import * as os from 'os';

export interface ClutterCandidate {
  path: string;
  isFolder: boolean;
  sizeFormatted: string;
  sizeBytes: number;
  fileCount: number;
  folderCount: number;
  category:
    | 'node_modules'
    | 'cache_store'
    | 'build_artifact'
    | 'temp_logs'
    | 'installer_leftover'
    | 'high_file_density';
  rebuildable: boolean;
  ageDays: number;
  context: string;
}

export async function handleClutterHunt(
  wiztree: WizTreeService,
  targetPath: string = process.env.USERPROFILE || os.homedir(),
  minSizeMb: number = 20,
  limit: number = 30,
  control: ScanControl = {}
) {
  const normPath = targetPath.trim();
  const minSizeBytes = minSizeMb * 1024 * 1024;
  const candidates: ClutterCandidate[] = [];

  // Folders with clutter patterns
  const checkFolder = (r: WizTreeRecord) => {
    if (r.sizeBytes < minSizeBytes && r.files < 3000) return;
    const lower = r.fileName.toLowerCase();
    const age = daysBetween(r.modified);

    // Node modules
    if (lower.includes('\\node_modules\\') || lower.endsWith('\\node_modules\\') || lower.endsWith('\\node_modules')) {
      candidates.push({
        path: r.fileName,
        isFolder: true,
        sizeFormatted: formatBytes(r.sizeBytes),
        sizeBytes: r.sizeBytes,
        fileCount: r.files,
        folderCount: r.folders,
        category: 'node_modules',
        rebuildable: true,
        ageDays: age,
        context: 'Node.js dependency tree. Rebuildable via package manager (npm/yarn/pnpm install).',
      });
      return;
    }

    // Dev Caches & Package Managers
    if (
      lower.includes('\\.cache\\') ||
      lower.includes('\\npm-cache\\') ||
      lower.includes('\\pnpm-store\\') ||
      lower.includes('\\.gradle\\caches\\') ||
      lower.includes('\\pip\\cache\\') ||
      lower.includes('\\cargo\\registry\\')
    ) {
      candidates.push({
        path: r.fileName,
        isFolder: true,
        sizeFormatted: formatBytes(r.sizeBytes),
        sizeBytes: r.sizeBytes,
        fileCount: r.files,
        folderCount: r.folders,
        category: 'cache_store',
        rebuildable: true,
        ageDays: age,
        context: 'Package manager or build cache. Can be safely pruned without breaking projects.',
      });
      return;
    }

    // Build Outputs
    if (
      lower.endsWith('\\target\\') ||
      lower.endsWith('\\dist\\') ||
      lower.endsWith('\\build\\') ||
      lower.includes('\\bin\\debug\\') ||
      lower.includes('\\bin\\release\\') ||
      lower.includes('\\obj\\debug\\') ||
      lower.includes('\\obj\\release\\') ||
      lower.endsWith('\\.next\\')
    ) {
      candidates.push({
        path: r.fileName,
        isFolder: true,
        sizeFormatted: formatBytes(r.sizeBytes),
        sizeBytes: r.sizeBytes,
        fileCount: r.files,
        folderCount: r.folders,
        category: 'build_artifact',
        rebuildable: true,
        ageDays: age,
        context: 'Compiled build artifact directory. Recreatable via project build commands.',
      });
      return;
    }

    // Temp & Crash Dumps
    if (lower.includes('\\appdata\\local\\temp\\') || lower.includes('\\windows\\temp\\') || lower.includes('\\crashdumps\\')) {
      candidates.push({
        path: r.fileName,
        isFolder: true,
        sizeFormatted: formatBytes(r.sizeBytes),
        sizeBytes: r.sizeBytes,
        fileCount: r.files,
        folderCount: r.folders,
        category: 'temp_logs',
        rebuildable: false,
        ageDays: age,
        context: 'Operating system or user temporary cache directory.',
      });
      return;
    }

    // High File Density (Cluster Slack / Performance Hog)
    if (r.files >= 5000 && r.sizeBytes < 1024 * 1024 * 1024) {
      candidates.push({
        path: r.fileName,
        isFolder: true,
        sizeFormatted: formatBytes(r.sizeBytes),
        sizeBytes: r.sizeBytes,
        fileCount: r.files,
        folderCount: r.folders,
        category: 'high_file_density',
        rebuildable: false,
        ageDays: age,
        context: `Contains ${r.files.toLocaleString()} small files. High cluster slack and indexer overhead.`,
      });
    }
  };

  // Leftover setup/installer binaries
  const checkInstaller = (r: WizTreeRecord) => {
    if (r.sizeBytes < minSizeBytes || !/\.(exe|msi|iso)$/i.test(r.fileName)) return;
    const lower = r.fileName.toLowerCase();
    const age = daysBetween(r.modified);

    if (
      (lower.includes('\\downloads\\') || lower.includes('\\desktop\\') || lower.includes('\\temp\\')) &&
      age >= 21
    ) {
      candidates.push({
        path: r.fileName,
        isFolder: false,
        sizeFormatted: formatBytes(r.sizeBytes),
        sizeBytes: r.sizeBytes,
        fileCount: 1,
        folderCount: 0,
        category: 'installer_leftover',
        rebuildable: false,
        ageDays: age,
        context: `Setup/installer file in user folder untouched for ${age} days.`,
      });
    }
  };

  const { scannedAt } = await wiztree.scan({ ...control, targetPath: normPath }, (r) => {
    if (r.isFolder) checkFolder(r);
    else checkInstaller(r);
  });

  // Deduplicate and sort by size descending (parents before children on equal size)
  const sorted = Array.from(new Map(candidates.map((c) => [c.path.toLowerCase(), c])).values())
    .sort((a, b) => b.sizeBytes - a.sizeBytes || a.path.length - b.path.length);

  // Drop candidates inside an already kept folder: its size already includes them.
  const unique: ClutterCandidate[] = [];
  const keptFolders: string[] = [];
  for (const c of sorted) {
    const lower = c.path.toLowerCase();
    if (keptFolders.some((f) => lower.startsWith(f))) continue;
    unique.push(c);
    if (c.isFolder) keptFolders.push(lower.endsWith('\\') ? lower : lower + '\\');
    if (unique.length >= limit) break;
  }

  const totalReclaimableBytes = unique.reduce((acc, cur) => acc + cur.sizeBytes, 0);

  return {
    scannedAt,
    searchedPath: normPath,
    totalCandidateCount: unique.length,
    potentialReclaimableSpace: formatBytes(totalReclaimableBytes),
    reclaimableBytes: totalReclaimableBytes,
    candidates: unique,
    aiGuidance:
      'Evaluate each candidate by category, age, and rebuildable status to assign dynamic confidence scores (%90+ for temp/caches/installers, %80 for build/node_modules, %50 for user data).',
  };
}
