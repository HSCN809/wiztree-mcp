import { WizTreeService } from '../wiztree.js';
import { formatBytes } from '../utils.js';

export async function handleOverview(
  wiztree: WizTreeService,
  drive: string = 'C:'
) {
  const normDrive = drive.trim().toUpperCase().replace(/[\/\\]+$/, '');
  const driveArg = `${normDrive}:`;

  // Single scan with depth 1 gives drive summary AND top root folders
  const records = await wiztree.scan({
    targetPath: driveArg,
    maxDepth: 1,
    exportFiles: false,
    exportFolders: true,
    sortBy: 1,
    timeoutMs: 60000,
  });

  if (records.length === 0) {
    return {
      drive: normDrive,
      message: 'No records returned from drive scan.',
    };
  }

  const root = records[0];
  const cap = root.driveCapacity || 0;
  const free = root.freeSpace || 0;
  const used = root.usedSpace || Math.max(0, cap - free);
  const freePct = cap > 0 ? ((free / cap) * 100).toFixed(1) + '%' : '0%';

  const summary = {
    drive: root.fileName,
    capacityBytes: cap,
    freeSpaceBytes: free,
    usedSpaceBytes: used,
    capacityFormatted: formatBytes(cap),
    freeSpaceFormatted: formatBytes(free),
    usedSpaceFormatted: formatBytes(used),
    freePercentage: freePct,
  };

  const rootItems = records
    .slice(1, 16)
    .map((r) => {
      const pct = used > 0 ? ((r.sizeBytes / used) * 100).toFixed(1) + '%' : 'N/A';
      return {
        folder: r.fileName,
        sizeFormatted: formatBytes(r.sizeBytes),
        sizeBytes: r.sizeBytes,
        fileCount: r.files,
        subfolderCount: r.folders,
        percentOfUsedDisk: pct,
        lastModified: r.modified,
      };
    });

  return {
    drive: summary,
    topRootFolders: rootItems,
    hint: 'Use wiztree_drill_down or wiztree_clutter_hunt on any suspicious folder to explore further.',
  };
}
