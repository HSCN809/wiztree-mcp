import { ScanControl, WizTreeService } from '../wiztree.js';
import { WizTreeRecord } from '../types.js';
import { formatBytes, LargestItems, percentOf, sizeFields } from '../utils.js';

export async function handleOverview(
  wiztree: WizTreeService,
  drive: string = 'C:',
  control: ScanControl = {}
) {
  const letter = /^\s*([a-z]):?[\\/]*\s*$/i.exec(drive)?.[1];
  if (!letter) {
    throw new Error(`"${drive}" is not a drive letter such as "C:". Use wiztree_drill_down for folders.`);
  }
  const driveArg = `${letter.toUpperCase()}:`;

  // Single scan with depth 1 gives drive summary AND top root folders
  let root: WizTreeRecord | undefined;
  const largest = new LargestItems<WizTreeRecord>(15);
  const { scannedAt } = await wiztree.scan({ ...control, targetPath: driveArg, maxDepth: 1 }, (r) => {
    if (!root) root = r;
    else if (r.isFolder) largest.add(r);
  });

  if (!root) {
    return {
      drive: driveArg,
      message: 'No records returned from drive scan.',
    };
  }

  const cap = root.driveCapacity || 0;
  const free = root.freeSpace || 0;
  const used = root.usedSpace || Math.max(0, cap - free);

  const summary = {
    drive: root.fileName,
    capacityBytes: cap,
    freeSpaceBytes: free,
    usedSpaceBytes: used,
    capacityFormatted: formatBytes(cap),
    freeSpaceFormatted: formatBytes(free),
    usedSpaceFormatted: formatBytes(used),
    freePercentage: percentOf(free, cap),
  };

  const rootItems = largest.toArray().map((r) => ({
    folder: r.fileName,
    ...sizeFields(r),
    fileCount: r.files,
    subfolderCount: r.folders,
    percentOfUsedDisk: percentOf(r.allocatedBytes, used),
    lastModified: r.modified,
  }));

  return {
    scannedAt,
    drive: summary,
    topRootFolders: rootItems,
    rootFoldersNotShown: largest.notShown(),
    hint: 'Use wiztree_drill_down to see what is inside a folder and how much of each subfolder is stale, or wiztree_find_stale to see what has not been used for a long time.',
  };
}
