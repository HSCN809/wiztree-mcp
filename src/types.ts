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
  isSystem: boolean; // Windows marks the item as part of the system
  driveCapacity?: number;
  freeSpace?: number;
  usedSpace?: number;
}
