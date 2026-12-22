import { ScanControl, WizTreeService } from '../wiztree.js';
import { WizTreeRecord } from '../types.js';
import { formatBytes, daysBetween, LargestItems } from '../utils.js';

export async function handleStaleFiles(
  wiztree: WizTreeService,
  targetPath: string,
  minSizeMb: number = 100,
  daysOld: number = 90,
  limit: number = 25,
  control: ScanControl = {}
) {
  const normPath = targetPath.trim();
  const minSizeBytes = minSizeMb * 1024 * 1024;

  const largest = new LargestItems<WizTreeRecord>(limit);
  const { scannedAt } = await wiztree.scan({ ...control, targetPath: normPath }, (r) => {
    if (r.isFolder || r.sizeBytes < minSizeBytes) return;
    if (daysBetween(r.modified) >= daysOld) largest.add(r);
  });

  const stale = largest
    .toArray()
    .map((r) => {
      const age = daysBetween(r.modified);
      return {
        path: r.fileName,
        sizeFormatted: formatBytes(r.sizeBytes),
        sizeBytes: r.sizeBytes,
        lastModified: r.modified,
        daysUntouched: age,
      };
    });

  return {
    scannedAt,
    scannedPath: normPath,
    minSizeMb,
    daysOldThreshold: daysOld,
    staleCount: stale.length,
    files: stale,
  };
}
