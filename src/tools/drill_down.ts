import { WizTreeService } from '../wiztree.js';
import { formatBytes } from '../utils.js';

export async function handleDrillDown(
  wiztree: WizTreeService,
  folderPath: string,
  depth: number = 1,
  limit: number = 20
) {
  const normPath = folderPath.trim();

  const records = await wiztree.scan({
    targetPath: normPath,
    maxDepth: depth,
    exportFiles: true,
    exportFolders: true,
    sortBy: 1,
  });

  if (records.length === 0) {
    return {
      path: normPath,
      items: [],
      message: 'No files or folders found, or path is inaccessible.',
    };
  }

  // Parent is usually the first record
  const parent = records[0];
  const children = records.slice(1, limit + 1).map((r) => {
    const pct =
      parent.sizeBytes > 0
        ? ((r.sizeBytes / parent.sizeBytes) * 100).toFixed(1) + '%'
        : '0%';

    return {
      name: r.fileName,
      isFolder: r.isFolder,
      sizeFormatted: formatBytes(r.sizeBytes),
      sizeBytes: r.sizeBytes,
      percentOfParent: pct,
      fileCount: r.files,
      folderCount: r.folders,
      lastModified: r.modified,
    };
  });

  return {
    parentFolder: parent.fileName,
    totalSizeBytes: parent.sizeBytes,
    totalSizeFormatted: formatBytes(parent.sizeBytes),
    totalFiles: parent.files,
    totalSubfolders: parent.folders,
    itemCountShown: children.length,
    items: children,
  };
}
