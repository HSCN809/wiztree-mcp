import { ScanControl, WizTreeService } from '../wiztree.js';
import { WizTreeRecord } from '../types.js';
import { LargestItems, percentOf, sizeFields } from '../utils.js';

export async function handleDrillDown(
  wiztree: WizTreeService,
  folderPath: string,
  depth: number = 1,
  limit: number = 20,
  control: ScanControl = {}
) {
  // The scanned folder itself is the first record.
  let parent: WizTreeRecord | undefined;
  const largest = new LargestItems<WizTreeRecord>(limit);
  const { scannedAt } = await wiztree.scan({ ...control, targetPath: folderPath, maxDepth: depth }, (r) => {
    if (parent) largest.add(r);
    else parent = r;
  });

  if (!parent) {
    return {
      path: folderPath,
      items: [],
      message: 'No files or folders found, or path is inaccessible.',
    };
  }

  const { sizeBytes: parentSize } = parent;
  const notShown = largest.notShown();
  return {
    scannedAt,
    parentFolder: parent.fileName,
    ...sizeFields(parent),
    totalFiles: parent.files,
    totalSubfolders: parent.folders,
    // Below the first level, items lie inside other items, so their sizes cannot be added up.
    notShown: depth === 1 ? notShown : { count: notShown.count },
    items: largest.toArray().map((r) => ({
      name: r.fileName,
      isFolder: r.isFolder,
      ...sizeFields(r),
      percentOfParent: percentOf(r.sizeBytes, parentSize),
      fileCount: r.files,
      folderCount: r.folders,
      lastModified: r.modified,
    })),
  };
}
