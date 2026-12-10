// Import adapter for a future local helper (PowerShell / native) that can see what browsers
// cannot: real drive capacity, allocated size, NTFS hard links. Nothing here runs a helper or a
// server. It only validates a JSON report the user chooses to load.

export interface HelperDrive {
  letter: string;
  totalBytes: number;
  freeBytes: number;
}
export interface HelperFile {
  path: string;
  sizeBytes: number;
  allocatedBytes?: number;
  hardLinkCount?: number;
}
export interface HelperReport {
  schema: 'disk-analyzer-helper/1';
  generatedAt: string;
  tool?: string;
  drives?: HelperDrive[];
  files?: HelperFile[];
}

export function parseHelperReport(json: string): HelperReport {
  let o: unknown;
  try {
    o = JSON.parse(json);
  } catch {
    throw new Error('That file is not valid JSON.');
  }
  const r = o as Partial<HelperReport>;
  if (r?.schema !== 'disk-analyzer-helper/1')
    throw new Error('Not a helper report (expected schema "disk-analyzer-helper/1").');
  const num = (v: unknown) => typeof v === 'number' && isFinite(v) && v >= 0;
  const drives = (r.drives ?? []).filter(
    (d) => typeof d.letter === 'string' && num(d.totalBytes) && num(d.freeBytes),
  );
  const files = (r.files ?? []).filter((f) => typeof f.path === 'string' && num(f.sizeBytes));
  return {
    schema: r.schema,
    generatedAt: String(r.generatedAt ?? ''),
    tool: r.tool,
    drives,
    files,
  };
}
