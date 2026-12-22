import { ScanControl, WizTreeService } from '../wiztree.js';
import { WizTreeRecord } from '../types.js';
import { createStaleCheck, formatBytes, LargestItems, percentOf, sizeFields, SizeTotals, staleBasis } from '../utils.js';

interface FolderItem extends WizTreeRecord {
  stale: SizeTotals; // stale files at any depth below the folder
}

type Item = FolderItem | (WizTreeRecord & { stale: boolean });

export async function handleDrillDown(
  wiztree: WizTreeService,
  folderPath: string,
  depth: number = 1,
  limit: number = 20,
  control: ScanControl = {},
  daysOld: number = 90
) {
  const lastAccessTracked = await wiztree.isLastAccessTracked();
  const isStale = createStaleCheck(daysOld, lastAccessTracked);

  let parent: FolderItem | undefined; // the scanned folder itself is the first record
  const largest = new LargestItems<Item>(limit);
  const open: FolderItem[] = []; // the folder being read and its parents

  const closeFolder = () => {
    const folder = open.pop()!;
    open.at(-1)?.stale.merge(folder.stale);
    if (open.length && (!depth || open.length <= depth)) largest.add(folder);
  };

  // Everything below is read, not only the listed levels, so that stale files count for every folder above them.
  const { scannedAt } = await wiztree.scan({ ...control, targetPath: folderPath }, (r) => {
    while (open.length && !r.fileName.startsWith(open.at(-1)!.fileName)) closeFolder();
    if (r.isFolder) {
      const folder = { ...r, stale: new SizeTotals() };
      parent ??= folder;
      open.push(folder);
      return;
    }
    const stale = isStale(r);
    if (stale) open.at(-1)?.stale.add(r);
    if (!depth || open.length <= depth) largest.add({ ...r, stale });
  });
  while (open.length) closeFolder();

  if (!parent) {
    return {
      path: folderPath,
      items: [],
      message: 'No files or folders found, or path is inaccessible.',
    };
  }

  const { allocatedBytes: parentSize, driveCapacity, freeSpace = 0, usedSpace = 0 } = parent;
  const staleFields = ({ stale }: FolderItem) => ({
    staleFiles: stale.count,
    staleAllocatedFormatted: formatBytes(stale.allocatedBytes),
    staleAllocatedBytes: stale.allocatedBytes,
  });
  const notShown = largest.notShown();
  return {
    scannedAt,
    parentFolder: parent.fileName,
    // WizTree also reports these for a folder that was scanned on its own, where they would mislead.
    ...(driveCapacity && parent.fileName.length === 'C:\\'.length && {
      drive: {
        capacityFormatted: formatBytes(driveCapacity),
        capacityBytes: driveCapacity,
        freeSpaceFormatted: formatBytes(freeSpace),
        freeSpaceBytes: freeSpace,
        usedSpaceFormatted: formatBytes(usedSpace),
        usedSpaceBytes: usedSpace,
      },
    }),
    ...sizeFields(parent),
    totalFiles: parent.files,
    totalSubfolders: parent.folders,
    daysOldThreshold: daysOld,
    staleBasedOn: staleBasis(lastAccessTracked),
    ...staleFields(parent),
    // Below the first level, items lie inside other items, so their sizes cannot be added up.
    notShown: depth === 1 ? notShown : { count: notShown.count },
    items: largest.toArray().map((r) => ({
      name: r.fileName,
      isFolder: r.isFolder,
      ...sizeFields(r),
      percentOfParent: percentOf(r.allocatedBytes, parentSize),
      ...(typeof r.stale === 'boolean'
        ? { stale: r.stale, created: r.created, lastAccessed: r.accessed }
        : { fileCount: r.files, folderCount: r.folders, ...staleFields(r as FolderItem) }),
      ...(r.isSystem && { markedAsSystem: true }),
      lastModified: r.modified,
    })),
  };
}
