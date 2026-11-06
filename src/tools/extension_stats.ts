import { WizTreeService } from '../wiztree.js';
import { formatBytes } from '../utils.js';
import * as path from 'path';

export async function handleExtensionStats(
  wiztree: WizTreeService,
  targetPath: string,
  limit: number = 15
) {
  const normPath = targetPath.trim();

  const records = await wiztree.scan({
    targetPath: normPath,
    exportFiles: true,
    exportFolders: false,
    sortBy: 1,
  });

  const extMap = new Map<string, { size: number; count: number }>();
  let totalBytes = 0;

  for (const r of records) {
    if (r.isFolder) continue;
    const ext = path.extname(r.fileName).toLowerCase() || '[no_extension]';
    totalBytes += r.sizeBytes;

    const current = extMap.get(ext) || { size: 0, count: 0 };
    current.size += r.sizeBytes;
    current.count += 1;
    extMap.set(ext, current);
  }

  const sorted = Array.from(extMap.entries())
    .map(([ext, data]) => ({
      extension: ext,
      totalSizeBytes: data.size,
      totalSizeFormatted: formatBytes(data.size),
      fileCount: data.count,
      percentage: totalBytes > 0 ? ((data.size / totalBytes) * 100).toFixed(1) + '%' : '0%',
    }))
    .sort((a, b) => b.totalSizeBytes - a.totalSizeBytes)
    .slice(0, limit);

  return {
    scannedPath: normPath,
    totalFilesScanned: records.filter((r) => !r.isFolder).length,
    totalSizeBytes: totalBytes,
    totalSizeFormatted: formatBytes(totalBytes),
    extensions: sorted,
  };
}
