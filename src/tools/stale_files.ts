import { ScanControl, WizTreeService } from '../wiztree.js';
import { WizTreeRecord } from '../types.js';
import { daysBetween, LargestItems, sizeFields } from '../utils.js';

export async function handleStaleFiles(
  wiztree: WizTreeService,
  targetPath: string,
  minSizeMb: number = 100,
  daysOld: number = 90,
  limit: number = 25,
  filterExclude?: string,
  control: ScanControl = {}
) {
  const minSizeBytes = minSizeMb * 1024 * 1024;
  const lastAccessTracked = await wiztree.isLastAccessTracked();

  const largest = new LargestItems<WizTreeRecord>(limit);
  const { scannedAt } = await wiztree.scan({ ...control, targetPath, filterExclude }, (r) => {
    if (r.isFolder || r.sizeBytes < minSizeBytes) return;
    if (daysBetween(r.modified) < daysOld) return;
    if (lastAccessTracked && r.accessed && daysBetween(r.accessed) < daysOld) return;
    largest.add(r);
  });

  return {
    scannedAt,
    scannedPath: targetPath,
    minSizeMb,
    daysOldThreshold: daysOld,
    lastAccessTracked,
    staleBasedOn: lastAccessTracked
      ? 'last modified and last accessed dates'
      : 'last modified date only, because Windows does not record last access on this PC',
    totalMatches: largest.totals.summary(),
    notShown: largest.notShown(),
    files: largest.toArray().map((r) => ({
      path: r.fileName,
      ...sizeFields(r),
      created: r.created,
      lastModified: r.modified,
      lastAccessed: r.accessed,
      daysSinceModified: daysBetween(r.modified),
      ...(r.accessed && { daysSinceAccessed: daysBetween(r.accessed) }),
    })),
  };
}
