const UNITS = ['B', 'KB', 'MB', 'GB', 'TB'];

/** Binary units (1 GB = 1024³), matching what Windows Explorer shows. */
export function fmtBytes(n: number): string {
  if (!isFinite(n) || n <= 0) return '0 B';
  let i = 0;
  let v = n;
  while (v >= 1024 && i < UNITS.length - 1) {
    v /= 1024;
    i++;
  }
  const digits = i === 0 || v >= 100 ? 0 : v >= 10 ? 1 : 2;
  return `${v.toFixed(digits)} ${UNITS[i]}`;
}

export const fmtCount = (n: number) => n.toLocaleString('en-US');

export function fmtDate(ms: number): string {
  if (!ms) return '—';
  return new Date(ms).toISOString().slice(0, 10);
}

export function fmtDateTime(ms: number): string {
  if (!ms) return '—';
  const d = new Date(ms);
  return `${d.toISOString().slice(0, 10)} ${d.toTimeString().slice(0, 5)}`;
}

export function fmtDuration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(s / 60);
  return `${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export const DAY = 86_400_000;

export function fmtAge(ms: number, now = Date.now()): string {
  if (!ms) return 'unknown';
  const d = Math.floor((now - ms) / DAY);
  if (d < 1) return 'today';
  if (d < 31) return `${d} d ago`;
  if (d < 365) return `${Math.round(d / 30)} mo ago`;
  return `${(d / 365).toFixed(1)} y ago`;
}

/** Last path segment. */
export const baseName = (p: string) => p.slice(p.lastIndexOf('/') + 1);
export const parentPath = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');
export const extOf = (name: string) => {
  const i = name.lastIndexOf('.');
  return i > 0 ? name.slice(i).toLowerCase() : '';
};
/** Shown paths use backslashes, matching Windows. Internally they are always `/`. */
export const displayPath = (p: string) => p.replace(/\//g, '\\');

export function csvCell(v: unknown): string {
  const s = v === undefined || v === null ? '' : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
