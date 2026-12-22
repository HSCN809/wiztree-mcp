import { runSystemTool, WizTreeService } from '../wiztree.js';
import { formatBytes, percentOf } from '../utils.js';

// Types 2 and 3 are removable and fixed disks; network drives (4) are left out on purpose.
const QUERY = `[Console]::OutputEncoding = [Text.Encoding]::UTF8
ConvertTo-Json -Compress -InputObject @(Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=2 or DriveType=3' |
  Select-Object DeviceID,VolumeName,FileSystem,DriveType,Size,FreeSpace)`;

export async function handleListDrives(wiztree: WizTreeService, signal?: AbortSignal) {
  const output = await runSystemTool(
    'WindowsPowerShell\\v1.0\\powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', QUERY],
    signal
  );
  const disks: any[] = JSON.parse(output);

  return {
    drives: disks
      .filter((d) => d.Size) // empty card readers report no size
      .map((d) => ({
        drive: d.DeviceID,
        label: d.VolumeName || '',
        type: d.DriveType === 2 ? 'removable' : 'fixed',
        fileSystem: d.FileSystem,
        capacityFormatted: formatBytes(d.Size),
        capacityBytes: d.Size,
        freeSpaceFormatted: formatBytes(d.FreeSpace),
        freeSpaceBytes: d.FreeSpace,
        freePercentage: percentOf(d.FreeSpace, d.Size),
        recentScanAt: wiztree.getSavedScanTime(d.DeviceID) ?? null,
      })),
  };
}
