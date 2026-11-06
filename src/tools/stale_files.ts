import { WizTreeService } from '../wiztree.js';
import { formatBytes, daysBetween } from '../utils.js';

export async function handleStaleFiles(
  wiztree: WizTreeService,
  targetPath: string,
  minSizeMb: number = 100,
  daysOld: number = 90,
  limit: number = 25
) {
  const normPath = targetPath.trim();
  const minSizeBytes = minSizeMb * 1024 * 1024;

  const records = await wiztree.scan({
    targetPath: normPath,
    exportFiles: true,
    exportFolders: false,
    sortBy: 3, // modified date descending
  });

  const stale = records
    .filter((r) => {
      if (r.isFolder) return false;
      if (r.sizeBytes < minSizeBytes) return false;
      const age = daysBetween(r.modified);
      return age >= daysOld;
    })
    .sort((a, b) => b.sizeBytes - a.sizeBytes)
    .slice(0, limit)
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
    scannedPath: normPath,
    minSizeMb,
    daysOldThreshold: daysOld,
    staleCount: stale.length,
    files: stale,
  };
}
