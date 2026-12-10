// The server may only read inside folders the person listed with --allow.
import { realpath, stat } from 'node:fs/promises';
import { isAbsolute, relative, resolve, sep } from 'node:path';

const inside = (root: string, p: string) => {
  const r = relative(root, p);
  return r === '' || (!isAbsolute(r) && r !== '..' && !r.startsWith(`..${sep}`));
};

/** Resolves `input` (following links) and returns it only if it is a folder inside an allowed one. */
export async function resolveAllowed(input: string, allowed: string[]): Promise<string> {
  if (!allowed.length)
    throw new Error(
      'Path scanning is off: no folders are allowed. Add `--allow <folder>` to the server arguments (see docs/mcp.md), or use disk_request_folder.',
    );
  const real = await realpath(resolve(input)).catch(() => {
    throw new Error(`Folder not found: ${input}`);
  });
  const roots = await Promise.all(allowed.map((a) => realpath(resolve(a)).catch(() => null)));
  if (!roots.some((root) => root && inside(root, real)))
    throw new Error(
      `Not allowed: ${input} is outside the allowed folders (${allowed.join(', ')}).`,
    );
  if (!(await stat(real)).isDirectory()) throw new Error(`Not a folder: ${input}`);
  return real;
}
