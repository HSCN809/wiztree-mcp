export function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  const val = parseFloat((bytes / Math.pow(k, i)).toFixed(2));
  return `${val} ${sizes[i]}`;
}

/**
 * Matches paths the way WizTree's own /filter does: case-insensitive patterns separated by "|".
 * A pattern with wildcards must match up to the end of the path; plain text may appear anywhere.
 * Unlike WizTree, a space is literal: WizTree reads "*\Common Files\*" as two patterns and hides unrelated files.
 */
export function createPathFilter(patterns: string): (filePath: string) => boolean {
  const sources = patterns
    .replace(/"/g, '')
    .split('|')
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => {
      const source = p
        .replace(/[.+^${}()[\]\\]/g, '\\$&')
        .replace(/^\*+/, '') // redundant and quadratic: the start of the path is not anchored
        .replace(/\*+/g, '.*')
        .replace(/\?/g, '.');
      return /[*?]/.test(p) ? `${source}$` : source;
    });
  const regex = new RegExp(sources.join('|'), 'i');
  return (filePath) => regex.test(filePath);
}

interface Sized {
  sizeBytes: number;
  allocatedBytes: number;
}

/** Allocated size is the disk space that deleting the item would free. */
export function sizeFields({ sizeBytes, allocatedBytes }: Sized) {
  return {
    sizeFormatted: formatBytes(sizeBytes),
    sizeBytes,
    allocatedFormatted: formatBytes(allocatedBytes),
    allocatedBytes,
  };
}

export function percentOf(part: number, whole: number): string {
  return whole > 0 ? ((part / whole) * 100).toFixed(1) + '%' : '0%';
}

export class SizeTotals implements Sized {
  count = 0;
  sizeBytes = 0;
  allocatedBytes = 0;

  add(item: Sized): void {
    this.count++;
    this.sizeBytes += item.sizeBytes;
    this.allocatedBytes += item.allocatedBytes;
  }

  merge(other: SizeTotals): void {
    this.count += other.count;
    this.sizeBytes += other.sizeBytes;
    this.allocatedBytes += other.allocatedBytes;
  }

  summary() {
    return { count: this.count, ...sizeFields(this) };
  }
}

/** Keeps only the items that take the most disk space while records are streamed, but totals all of them. */
export class LargestItems<T extends Sized> {
  readonly totals = new SizeTotals();
  private items: T[] = [];

  constructor(private readonly limit: number) {}

  add(item: T): void {
    this.totals.add(item);
    this.items.push(item);
    if (this.items.length >= this.limit * 2 + 1000) this.items = this.toArray();
  }

  toArray(): T[] {
    return this.items.sort((a, b) => b.allocatedBytes - a.allocatedBytes || b.sizeBytes - a.sizeBytes).slice(0, this.limit);
  }

  notShown() {
    const rest = new SizeTotals();
    const shown = this.toArray();
    rest.count = this.totals.count - shown.length;
    rest.sizeBytes = this.totals.sizeBytes - shown.reduce((sum, i) => sum + i.sizeBytes, 0);
    rest.allocatedBytes = this.totals.allocatedBytes - shown.reduce((sum, i) => sum + i.allocatedBytes, 0);
    return rest.summary();
  }
}

/** Tells whether a file was neither modified nor accessed for daysOld days; an unknown modification date counts as recent. */
export function createStaleCheck(daysOld: number, useLastAccess: boolean) {
  // Dates are compared as text because parsing millions of them takes far longer.
  const pad = (n: number) => String(n).padStart(2, '0');
  const d = new Date(Date.now() - daysOld * 24 * 60 * 60 * 1000);
  const time = [d.getHours(), d.getMinutes(), d.getSeconds()].map(pad).join(':');
  const cutoff = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())} ${time}`;
  const isOld = (date: string) => date.slice(0, 4) + date.slice(5, 7) + date.slice(8) <= cutoff;
  return (r: { modified: string; accessed?: string }): boolean =>
    r.modified !== '' && isOld(r.modified) && (!useLastAccess || !r.accessed || isOld(r.accessed));
}

export function staleBasis(lastAccessTracked: boolean): string {
  return lastAccessTracked
    ? 'last modified and last accessed dates'
    : 'last modified date only, because Windows does not record last access on this PC';
}

export function daysBetween(dateStr: string): number {
  try {
    // WizTree date format: "YYYY.MM.DD HH:mm:ss" or ISO
    const normalized = dateStr.replace(/\./g, '-');
    const past = new Date(normalized).getTime();
    if (isNaN(past)) return 0;
    const now = Date.now();
    return Math.max(0, Math.floor((now - past) / (1000 * 60 * 60 * 24)));
  } catch {
    return 0;
  }
}
