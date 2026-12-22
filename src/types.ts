export interface WizTreeRecord {
  fileName: string;
  sizeBytes: number;
  allocatedBytes: number;
  modified: string;
  created?: string;
  accessed?: string;
  files: number;
  folders: number;
  isFolder: boolean;
  driveCapacity?: number;
  freeSpace?: number;
  usedSpace?: number;
}
