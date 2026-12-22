export interface WizTreeRecord {
  fileName: string;
  sizeBytes: number;
  allocatedBytes: number;
  modified: string;
  created?: string;
  accessed?: string;
  attributes: number;
  files: number;
  folders: number;
  isFolder: boolean;
  driveCapacity?: number;
  freeSpace?: number;
  usedSpace?: number;
}

export interface DriveSummary {
  drive: string;
  capacityBytes: number;
  freeSpaceBytes: number;
  usedSpaceBytes: number;
  capacityFormatted: string;
  freeSpaceFormatted: string;
  usedSpaceFormatted: string;
  freePercentage: string;
}

export interface ClutterItem {
  path: string;
  sizeBytes: number;
  sizeFormatted: string;
  fileCount: number;
  folderCount: number;
  category: 'node_modules' | 'cache' | 'build_artifact' | 'temp_logs' | 'high_file_density' | 'installer_leftover';
  rebuildable: boolean;
  contextReason: string;
}

export interface ExtensionStat {
  extension: string;
  totalSizeBytes: number;
  totalSizeFormatted: string;
  fileCount: number;
  percentageOfScanned: string;
}
