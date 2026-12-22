import { ScanControl, WizTreeService } from '../wiztree.js';
import { WizTreeRecord } from '../types.js';
import { LargestItems, sizeFields } from '../utils.js';

export async function handleTopFiles(
  wiztree: WizTreeService,
  targetPath: string,
  minSizeMb: number = 50,
  filter?: string,
  filterExclude?: string,
  limit: number = 25,
  control: ScanControl = {}
) {
  const minSizeBytes = minSizeMb * 1024 * 1024;
  // WizTree's sortBy only orders within each folder, so the largest files are picked globally here.
  const largest = new LargestItems<WizTreeRecord>(limit);
  const { scannedAt } = await wiztree.scan({ ...control, targetPath, filter, filterExclude }, (r) => {
    if (!r.isFolder && r.sizeBytes >= minSizeBytes) largest.add(r);
  });

  return {
    scannedAt,
    searchedPath: targetPath,
    filter: filter || 'all',
    minSizeMb,
    totalMatches: largest.totals.summary(),
    notShown: largest.notShown(),
    files: largest.toArray().map((r) => ({
      path: r.fileName,
      ...sizeFields(r),
      lastModified: r.modified,
    })),
  };
}
