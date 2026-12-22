import { ScanControl, WizTreeService } from '../wiztree.js';
import { WizTreeRecord } from '../types.js';
import { formatBytes, LargestItems } from '../utils.js';

export async function handleTopFiles(
  wiztree: WizTreeService,
  targetPath: string,
  minSizeMb: number = 50,
  filter?: string,
  filterExclude?: string,
  limit: number = 25,
  control: ScanControl = {}
) {
  const normPath = targetPath.trim();

  const minSizeBytes = minSizeMb * 1024 * 1024;
  // WizTree's sortBy only orders within each folder, so the largest files are picked globally here.
  const largest = new LargestItems<WizTreeRecord>(limit);
  const { scannedAt } = await wiztree.scan(
    { ...control, targetPath: normPath, filter, filterExclude },
    (r) => {
      if (!r.isFolder && r.sizeBytes >= minSizeBytes) largest.add(r);
    }
  );

  const filtered = largest
    .toArray()
    .map((r) => ({
      path: r.fileName,
      sizeFormatted: formatBytes(r.sizeBytes),
      sizeBytes: r.sizeBytes,
      lastModified: r.modified,
    }));

  return {
    scannedAt,
    searchedPath: normPath,
    filter: filter || 'all',
    minSizeMb,
    matchCount: filtered.length,
    files: filtered,
  };
}
