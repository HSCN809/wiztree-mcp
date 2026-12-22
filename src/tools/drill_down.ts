import { ScanControl, WizTreeService } from '../wiztree.js';
import { WizTreeRecord } from '../types.js';
import { formatBytes, LargestItems } from '../utils.js';

export async function handleDrillDown(
  wiztree: WizTreeService,
  folderPath: string,
  depth: number = 1,
  limit: number = 20,
  control: ScanControl = {}
) {
  const normPath = folderPath.trim();

  // The scanned folder itself is the first record.
  let parent: WizTreeRecord | undefined;
  const largest = new LargestItems<WizTreeRecord>(limit);
  const { scannedAt } = await wiztree.scan({ ...control, targetPath: normPath, maxDepth: depth }, (r) => {
    if (parent) largest.add(r);
    else parent = r;
  });

  if (!parent) {
    return {
      path: normPath,
      items: [],
      message: 'No files or folders found, or path is inaccessible.',
    };
  }

  const parentSize = parent.sizeBytes;
  const children = largest.toArray().map((r) => {
    const pct =
      parentSize > 0
        ? ((r.sizeBytes / parentSize) * 100).toFixed(1) + '%'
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
    scannedAt,
    parentFolder: parent.fileName,
    totalSizeBytes: parent.sizeBytes,
    totalSizeFormatted: formatBytes(parent.sizeBytes),
    totalFiles: parent.files,
    totalSubfolders: parent.folders,
    itemCountShown: children.length,
    items: children,
  };
}
