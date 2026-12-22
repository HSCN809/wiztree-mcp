import { ScanControl, WizTreeService } from '../wiztree.js';
import { WizTreeRecord } from '../types.js';
import { daysBetween, LargestItems, sizeFields, SizeTotals } from '../utils.js';

/** Stale files with the newest dates among them; WizTree dates sort as text. */
class StaleGroup extends SizeTotals {
  newestModified = '';
  newestAccessed = '';

  constructor(
    readonly folder: WizTreeRecord,
    readonly isEntireFolder: boolean
  ) {
    super();
  }

  addFile(r: WizTreeRecord): void {
    this.add(r);
    this.keepNewest(r.modified, r.accessed ?? '');
  }

  merge(other: StaleGroup): void {
    this.count += other.count;
    this.sizeBytes += other.sizeBytes;
    this.allocatedBytes += other.allocatedBytes;
    this.keepNewest(other.newestModified, other.newestAccessed);
  }

  private keepNewest(modified: string, accessed: string): void {
    if (modified > this.newestModified) this.newestModified = modified;
    if (accessed > this.newestAccessed) this.newestAccessed = accessed;
  }
}

interface OpenFolder {
  everything: StaleGroup;
  direct: StaleGroup;
  directFiles: number;
  staleSubfolders: StaleGroup[];
}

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

  const staleFiles = new SizeTotals();
  const largestFiles = new LargestItems<WizTreeRecord>(limit);
  const largestFolders = new LargestItems<StaleGroup & { otherFiles?: number }>(limit);
  const open: OpenFolder[] = []; // the folder being read and its parents

  // Every stale file ends up in exactly one group: its topmost entirely stale folder, or else the folder it lies in.
  const closeFolder = () => {
    const { everything, direct, directFiles, staleSubfolders } = open.pop()!;
    const parent = open.at(-1);
    parent?.everything.merge(everything);

    // WizTree's own count also covers excluded files, so a folder containing those is never called entirely stale.
    if (everything.count > 0 && everything.count === everything.folder.files) {
      if (parent) parent.staleSubfolders.push(everything);
      else largestFolders.add(everything);
      return;
    }
    for (const group of staleSubfolders) largestFolders.add(group);
    if (direct.count > 0) largestFolders.add(Object.assign(direct, { otherFiles: directFiles - direct.count }));
  };

  // A folder is followed by everything below it.
  const { scannedAt } = await wiztree.scan({ ...control, targetPath, filterExclude }, (r) => {
    while (open.length && !r.fileName.startsWith(open.at(-1)!.everything.folder.fileName)) closeFolder();

    if (r.isFolder) {
      open.push({
        everything: new StaleGroup(r, true),
        direct: new StaleGroup(r, false),
        directFiles: 0,
        staleSubfolders: [],
      });
      return;
    }

    const folder = open.at(-1);
    if (folder) folder.directFiles++;
    if (daysBetween(r.modified) < daysOld) return;
    if (lastAccessTracked && r.accessed && daysBetween(r.accessed) < daysOld) return;
    staleFiles.add(r);
    folder?.everything.addFile(r);
    folder?.direct.addFile(r);
    if (r.sizeBytes >= minSizeBytes) largestFiles.add(r);
  });
  while (open.length) closeFolder();

  return {
    scannedAt,
    scannedPath: targetPath,
    daysOldThreshold: daysOld,
    lastAccessTracked,
    staleBasedOn: lastAccessTracked
      ? 'last modified and last accessed dates'
      : 'last modified date only, because Windows does not record last access on this PC',
    allStaleFiles: staleFiles.summary(),
    folders: largestFolders.toArray().map((g) => ({
      path: g.folder.fileName,
      stale: g.isEntireFolder ? 'entire folder with all subfolders' : 'only some files directly in this folder',
      staleFileCount: g.count,
      ...(!g.isEntireFolder && { otherFilesDirectlyInFolder: g.otherFiles }),
      ...sizeFields(g),
      ...(g.folder.isSystem && { markedAsSystem: true }),
      newestModified: g.newestModified,
      ...(g.newestAccessed && { newestAccessed: g.newestAccessed }),
    })),
    foldersNotShown: largestFolders.notShown(),
    minSizeMb,
    largeFiles: largestFiles.toArray().map((r) => ({
      path: r.fileName,
      ...sizeFields(r),
      ...(r.isSystem && { markedAsSystem: true }),
      created: r.created,
      lastModified: r.modified,
      lastAccessed: r.accessed,
      daysSinceModified: daysBetween(r.modified),
      ...(r.accessed && { daysSinceAccessed: daysBetween(r.accessed) }),
    })),
    largeFilesNotShown: largestFiles.notShown(),
  };
}
