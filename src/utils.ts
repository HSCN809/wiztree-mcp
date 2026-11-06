export function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  const val = parseFloat((bytes / Math.pow(k, i)).toFixed(2));
  return `${val} ${sizes[i]}`;
}

export function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === ',' && !inQuotes) {
      result.push(current);
      current = '';
    } else {
      current += char;
    }
  }
  result.push(current);
  return result;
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
