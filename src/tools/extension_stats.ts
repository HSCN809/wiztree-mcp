import * as path from 'path';
import { ScanControl, WizTreeService } from '../wiztree.js';
import { LargestItems, percentOf, sizeFields, SizeTotals } from '../utils.js';

export async function handleExtensionStats(
  wiztree: WizTreeService,
  targetPath: string,
  limit: number = 15,
  control: ScanControl = {}
) {
  const extMap = new Map<string, SizeTotals>();
  const total = new SizeTotals();

  const { scannedAt } = await wiztree.scan({ ...control, targetPath }, (r) => {
    if (r.isFolder) return;
    const ext = path.extname(r.fileName).toLowerCase() || '[no_extension]';
    let totals = extMap.get(ext);
    if (!totals) extMap.set(ext, (totals = new SizeTotals()));
    totals.add(r);
    total.add(r);
  });

  const largest = new LargestItems<{ extension: string; count: number; sizeBytes: number; allocatedBytes: number }>(limit);
  for (const [extension, { count, sizeBytes, allocatedBytes }] of extMap) {
    largest.add({ extension, count, sizeBytes, allocatedBytes });
  }
  const { count: extensionsNotShown, ...sizeNotShown } = largest.notShown();

  return {
    scannedAt,
    scannedPath: targetPath,
    totalFiles: total.summary(),
    notShown: { extensionCount: extensionsNotShown, ...sizeNotShown },
    extensions: largest.toArray().map((e) => ({
      extension: e.extension,
      fileCount: e.count,
      ...sizeFields(e),
      percentage: percentOf(e.allocatedBytes, total.allocatedBytes),
    })),
  };
}
