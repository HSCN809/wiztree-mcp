import * as fs from 'fs';
import * as path from 'path';
import { ScanControl, WizTreeService } from '../wiztree.js';
import { WizTreeRecord } from '../types.js';
import { daysBetween, LargestItems, sizeFields, SizeTotals } from '../utils.js';

type ClutterCategory =
  | 'node_modules'
  | 'cache_store'
  | 'build_artifact'
  | 'temp_logs'
  | 'installer_leftover'
  | 'high_file_density';

interface ClutterMatch extends WizTreeRecord {
  category: ClutterCategory;
  matchedBy: string;
}

// Names only select candidates; whether something can be deleted is for the AI and the user to judge.
const FOLDER_NAMES: [string, ClutterCategory][] = [
  ['node_modules', 'node_modules'],
  ['.cache', 'cache_store'],
  ['npm-cache', 'cache_store'],
  ['pnpm-store', 'cache_store'],
  ['.pnpm-store', 'cache_store'],
  ['.gradle\\caches', 'cache_store'],
  ['pip\\cache', 'cache_store'],
  ['.cargo\\registry', 'cache_store'],
  ['target', 'build_artifact'],
  ['dist', 'build_artifact'],
  ['build', 'build_artifact'],
  ['bin\\debug', 'build_artifact'],
  ['bin\\release', 'build_artifact'],
  ['obj\\debug', 'build_artifact'],
  ['obj\\release', 'build_artifact'],
  ['.next', 'build_artifact'],
  ['appdata\\local\\temp', 'temp_logs'],
  ['windows\\temp', 'temp_logs'],
  ['crashdumps', 'temp_logs'],
];
const INSTALLER = /\\(downloads|desktop|temp)\\.*\.(exe|msi|iso)$/;
const INSTALLER_MIN_DAYS = 21;
const DENSE_FOLDER_FILES = 5000;
const DENSE_FOLDER_MAX_BYTES = 1024 * 1024 * 1024;
const NEARBY_FILES_LIMIT = 30;

/** Names of the files next to a folder, e.g. the package.json beside node_modules. */
function listNearbyFiles(folder: string): string[] {
  try {
    return fs
      .readdirSync(path.win32.dirname(folder), { withFileTypes: true })
      .filter((entry) => entry.isFile())
      .slice(0, NEARBY_FILES_LIMIT)
      .map((entry) => entry.name);
  } catch {
    return [];
  }
}

export async function handleClutterHunt(
  wiztree: WizTreeService,
  targetPath: string,
  minSizeMb: number = 20,
  limit: number = 30,
  filterExclude?: string,
  control: ScanControl = {}
) {
  const minSizeBytes = minSizeMb * 1024 * 1024;
  const largest = new LargestItems<ClutterMatch>(limit);
  const byCategory = new Map<ClutterCategory, SizeTotals>();
  const parentsOfMatches = new Set<string>();
  const denseFolders: WizTreeRecord[] = [];
  let matchedFolder: string | undefined;

  const add = (r: WizTreeRecord, category: ClutterCategory, matchedBy: string) => {
    largest.add({ ...r, category, matchedBy });
    if (!byCategory.has(category)) byCategory.set(category, new SizeTotals());
    byCategory.get(category)!.add(r);
  };

  const { scannedAt } = await wiztree.scan({ ...control, targetPath, filterExclude }, (r) => {
    const lower = r.fileName.toLowerCase();
    // Everything below a folder follows it in the scan and is already part of its size.
    if (matchedFolder && lower.startsWith(matchedFolder)) return;

    if (r.isFolder) {
      if (r.sizeBytes < minSizeBytes && r.files < 3000) return;
      const match = FOLDER_NAMES.find(([name]) => lower.endsWith(`\\${name}\\`));
      if (!match) {
        if (r.files >= DENSE_FOLDER_FILES && r.sizeBytes < DENSE_FOLDER_MAX_BYTES) denseFolders.push(r);
        return;
      }
      add(r, match[1], `folder name ${match[0]}`);
      matchedFolder = lower;
    } else {
      if (r.sizeBytes < minSizeBytes) return;
      const match = INSTALLER.exec(lower);
      if (!match || daysBetween(r.modified) < INSTALLER_MIN_DAYS) return;
      add(r, 'installer_leftover', `.${match[2]} in ${match[1]}, modified ${INSTALLER_MIN_DAYS}+ days ago`);
    }

    for (let end = lower.lastIndexOf('\\', lower.length - 2); end > 0; end = lower.lastIndexOf('\\', end - 1)) {
      const parent = lower.slice(0, end + 1);
      if (parentsOfMatches.has(parent)) break;
      parentsOfMatches.add(parent);
    }
  });

  // A dense folder that contains a more specific match would count and hide that match.
  matchedFolder = undefined;
  for (const r of denseFolders) {
    const lower = r.fileName.toLowerCase();
    if (parentsOfMatches.has(lower) || (matchedFolder && lower.startsWith(matchedFolder))) continue;
    add(r, 'high_file_density', `${DENSE_FOLDER_FILES}+ files in under 1 GB`);
    matchedFolder = lower;
  }

  return {
    scannedAt,
    searchedPath: targetPath,
    lastAccessTracked: await wiztree.isLastAccessTracked(),
    totalMatches: largest.totals.summary(),
    notShown: largest.notShown(),
    byCategory: Object.fromEntries([...byCategory].map(([category, totals]) => [category, totals.summary()])),
    candidates: largest.toArray().map((r) => ({
      path: r.fileName,
      isFolder: r.isFolder,
      category: r.category,
      matchedBy: r.matchedBy,
      ...sizeFields(r),
      created: r.created,
      lastModified: r.modified,
      // Scanning a folder already updates its access date, so only files report one.
      ...(r.isFolder
        ? { fileCount: r.files, folderCount: r.folders, nearbyFiles: listNearbyFiles(r.fileName) }
        : { lastAccessed: r.accessed }),
    })),
  };
}
