// Async enrichment: the few places the analyzer reads file content (always headers/tails):
// the git reflog, a zip's central directory, GGUF / safetensors headers.
import { fmtBytes } from '../format';
import { find, pathOf, type TNode } from '../scan/tree';
import type { Finding } from '../types';
import { categories } from './categories';
import type { Project } from './engine';
import {
  lastCommitFromReflog,
  parseModelName,
  parseSafetensorsHeader,
  parseZipTail,
  summarizeSafetensors,
} from './probes';

const dec = new TextDecoder();

export async function readGitCommit(project: TNode): Promise<number | null> {
  const git = project.children.find((c) => c.dir && c.name === '.git');
  const logs = git?.children.find((c) => c.dir && c.name === 'logs');
  const head = logs?.children.find((c) => !c.dir && c.name === 'HEAD');
  if (!logs?.fs || !head) return null;
  try {
    const bytes = await logs.fs.read('HEAD', Math.max(0, head.size - 8192), 8192);
    return lastCommitFromReflog(dec.decode(bytes));
  } catch {
    return null;
  }
}

const probeOf = new Map<string, string>();
for (const c of categories)
  for (const r of c.rules) if (r.probe) probeOf.set(`${c.id}/${r.id}`, r.probe);

const fmtParams = (n: number) =>
  n >= 1e9 ? `${(n / 1e9).toFixed(2)} B` : `${(n / 1e6).toFixed(1)} M`;

export interface EnrichHooks {
  signal?: AbortSignal;
  onNote?: (note: string) => void;
}

/** Fills in git commits per project and runs each finding's content probe. */
export async function enrich(
  root: TNode,
  findings: Finding[],
  projects: Project[],
  hooks: EnrichHooks = {},
): Promise<Map<string, number | null>> {
  const commits = new Map<string, number | null>();
  for (const p of projects) {
    if (hooks.signal?.aborted) break;
    commits.set(p.path, await readGitCommit(p.node));
  }

  const quantGroups = new Map<string, { f: Finding; quant: string }[]>();
  let done = 0;
  for (const f of findings) {
    if (hooks.signal?.aborted) break;
    const probe = probeOf.get(f.ruleId.replace(/@\d+$/, ''));
    if (!probe) continue;
    const node = find(root, f.path);
    if (!node?.parent?.fs) continue;
    hooks.onNote?.(`Reading ${node.name} (${++done})`);
    try {
      if (probe === 'zip-vs-sibling') await probeZip(f, node);
      else if (probe === 'gguf') await probeGguf(f, node, quantGroups);
      else if (probe === 'safetensors') await probeSafetensors(f, node);
    } catch {
      f.evidence.push(
        'Its header could not be read (permission or file in use): identification is by name only',
      );
    }
  }
  for (const group of quantGroups.values()) {
    if (new Set(group.map((g) => g.quant)).size < 2) continue;
    for (const g of group) {
      const others = group.filter((o) => o !== g).map((o) => `${o.quant} (${fmtBytes(o.f.size)})`);
      g.f.evidence.push(
        `Other quantizations of this model in the same folder: ${others.join(', ')}. Possible redundancy: they are different files, not identical copies.`,
      );
    }
  }
  return commits;
}

async function probeZip(f: Finding, n: TNode): Promise<void> {
  const fs = n.parent!.fs!;
  const tail = await fs.read(n.name, Math.max(0, n.size - 1024 * 1024), 1024 * 1024);
  const entries = parseZipTail(tail);
  const stem = n.name.replace(/\.[^.]+$/, '').toLowerCase();
  const folder = n.parent!.children.find((c) => c.dir && c.name.toLowerCase() === stem);
  if (!entries || !folder) {
    f.evidence.push('Archive contents could not be listed, so the match is by name only');
    return;
  }
  const zipSize = entries.reduce((s, e) => s + e.size, 0);
  const sameCount = entries.length === folder.count;
  const sameSize = zipSize === folder.size;
  const near =
    Math.abs(zipSize - folder.size) <= folder.size * 0.02 &&
    Math.abs(entries.length - folder.count) <= Math.max(2, folder.count * 0.05);
  if (sameCount && sameSize) {
    f.confidence = 'high';
    f.evidence.push(
      `Verified: the archive lists ${entries.length} files totalling ${fmtBytes(zipSize)}, identical to the folder (${folder.count} files, ${fmtBytes(folder.size)})`,
    );
  } else if (near) {
    f.evidence.push(
      `Archive lists ${entries.length} files / ${fmtBytes(zipSize)}; folder has ${folder.count} / ${fmtBytes(folder.size)}: very similar, not identical`,
    );
  } else {
    f.confidence = 'low';
    f.risk = 'manual';
    f.evidence.push(
      `Contents differ: the archive lists ${entries.length} files / ${fmtBytes(zipSize)} but the folder has ${folder.count} / ${fmtBytes(folder.size)}. Do not treat them as the same.`,
    );
  }
}

async function probeGguf(
  f: Finding,
  n: TNode,
  groups: Map<string, { f: Finding; quant: string }[]>,
): Promise<void> {
  const head = await n.parent!.fs!.read(n.name, 0, 8);
  const magic = dec.decode(head.subarray(0, 4));
  if (magic !== 'GGUF') {
    f.confidence = 'low';
    f.evidence.push(
      'The file does not start with the GGUF magic bytes: it may not be a GGUF model',
    );
    return;
  }
  const version = new DataView(head.buffer, head.byteOffset, head.byteLength).getUint32(4, true);
  f.confidence = 'high';
  f.evidence.push(`GGUF header verified (format version ${version})`);
  const info = parseModelName(n.name);
  f.evidence.push(`Model family (from file name): ${info.family || 'unknown'}`);
  if (info.params) f.evidence.push(`Parameters (from file name): ${info.params}`);
  if (info.quant) {
    f.evidence.push(`Quantization (from file name): ${info.quant}`);
    const k = `${pathOf(n.parent!)}|${info.family}`;
    const arr = groups.get(k) ?? [];
    arr.push({ f, quant: info.quant });
    groups.set(k, arr);
  }
}

async function probeSafetensors(f: Finding, n: TNode): Promise<void> {
  if (!n.name.toLowerCase().endsWith('.safetensors')) return;
  const fs = n.parent!.fs!;
  const lenBytes = await fs.read(n.name, 0, 8);
  const h = parseSafetensorsHeader(lenBytes);
  if (!h) {
    f.confidence = 'low';
    f.evidence.push('The file does not have a valid safetensors header');
    return;
  }
  const json = dec.decode(await fs.read(n.name, 8, h.headerLen));
  const info = summarizeSafetensors(json);
  if (!info) {
    f.confidence = 'low';
    f.evidence.push('The safetensors header could not be parsed');
    return;
  }
  f.confidence = 'high';
  f.evidence.push(
    `safetensors header verified: ${info.tensors} tensors, about ${fmtParams(info.params)} parameters, ${info.dtypes.join('/')}`,
  );
}
