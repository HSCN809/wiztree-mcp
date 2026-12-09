import { WizTreeService } from '../wiztree.js';
import { formatBytes } from '../utils.js';

export async function handleTopFiles(
  wiztree: WizTreeService,
  targetPath: string,
  minSizeMb: number = 50,
  filter?: string,
  filterExclude?: string,
  limit: number = 25
) {
  const normPath = targetPath.trim();

  const records = await wiztree.scan({
    targetPath: normPath,
    exportFiles: true,
    exportFolders: false,
    filter,
    filterExclude,
    sortBy: 1,
  });

  const minSizeBytes = minSizeMb * 1024 * 1024;
  // WizTree's sortBy only orders within each folder, so sort the files globally here.
  const filtered = records
    .filter((r) => !r.isFolder && r.sizeBytes >= minSizeBytes)
    .sort((a, b) => b.sizeBytes - a.sizeBytes)
    .slice(0, limit)
    .map((r) => ({
      path: r.fileName,
      sizeFormatted: formatBytes(r.sizeBytes),
      sizeBytes: r.sizeBytes,
      lastModified: r.modified,
    }));

  return {
    searchedPath: normPath,
    filter: filter || 'all',
    minSizeMb,
    matchCount: filtered.length,
    files: filtered,
  };
}
