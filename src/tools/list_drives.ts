import { runSystemTool, WizTreeService } from '../wiztree.js';
import { formatBytes, percentOf } from '../utils.js';

// Types 2 and 3 are removable and fixed disks; network drives (4) are left out on purpose.
// DriveInfo asks Windows directly; the WMI service behind Get-CimInstance can be slow to answer.
const QUERY = `[Console]::OutputEncoding = [Text.Encoding]::UTF8
ConvertTo-Json -Compress -InputObject @([IO.DriveInfo]::GetDrives() |
  Where-Object { $_.DriveType -in 2,3 -and $_.IsReady } |
  Select-Object Name,VolumeLabel,DriveFormat,DriveType,TotalSize,TotalFreeSpace)`;

export async function handleListDrives(wiztree: WizTreeService, signal?: AbortSignal) {
  const output = await runSystemTool(
    'WindowsPowerShell\\v1.0\\powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', QUERY],
    signal
  );
  const disks: any[] = JSON.parse(output);

  return {
    drives: disks
      .filter((d) => d.TotalSize) // a disk removed during the query reports no size
      .map((d) => ({
        drive: d.Name.slice(0, 2),
        label: d.VolumeLabel || '',
        type: d.DriveType === 2 ? 'removable' : 'fixed',
        fileSystem: d.DriveFormat,
        capacityFormatted: formatBytes(d.TotalSize),
        capacityBytes: d.TotalSize,
        freeSpaceFormatted: formatBytes(d.TotalFreeSpace),
        freeSpaceBytes: d.TotalFreeSpace,
        freePercentage: percentOf(d.TotalFreeSpace, d.TotalSize),
        recentScanAt: wiztree.getSavedScanTime(d.Name.slice(0, 2)) ?? null,
      })),
  };
}
