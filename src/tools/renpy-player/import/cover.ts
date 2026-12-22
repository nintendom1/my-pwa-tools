// Cover candidates, picked from entry names only (pure). Raster formats only, never svg.
export interface CoverCandidate {
  /** Which archive holds it: the outer web export or the inner game.zip. */
  from: 'outer' | 'inner';
  name: string;
}

const RASTER = /\.(png|jpe?g|webp)$/i;
const OUTER_FILES = ['icons/icon-512x512.png', 'web-icon.png'];
const GUI_FILES = ['game/gui/main_menu.png', 'game/gui/window_icon.png'];

/**
 * Best first: the export's own files (web-presplash.*, icons/icon-512x512.png, web-icon.png), then
 * game/gui/main_menu.png and game/gui/window_icon.png, from the outer archive when the file is a
 * remote one, otherwise from inside game.zip.
 */
export function coverCandidates(
  outerNames: string[],
  innerNames: string[],
  prefix: string,
  webExport: boolean,
): CoverCandidate[] {
  const out: CoverCandidate[] = [];
  const outer = new Set(outerNames);
  const inner = new Set(innerNames);
  if (webExport) {
    const presplash = outerNames
      .filter((n) => n.startsWith(`${prefix}web-presplash.`) && RASTER.test(n))
      .filter((n) => !n.slice(prefix.length).includes('/'))
      .sort();
    for (const name of presplash) out.push({ from: 'outer', name });
    for (const f of OUTER_FILES)
      if (outer.has(prefix + f)) out.push({ from: 'outer', name: prefix + f });
  }
  for (const f of GUI_FILES) {
    if (webExport && outer.has(prefix + f)) out.push({ from: 'outer', name: prefix + f });
    else if (inner.has(f)) out.push({ from: 'inner', name: f });
  }
  return out;
}

/** The raster format of the leading bytes (not the name or type), or null. SVG is never one. */
export function sniffRaster(b: Uint8Array): 'png' | 'jpeg' | 'webp' | null {
  const at = (i: number, s: string) => [...s].every((c, k) => b[i + k] === c.charCodeAt(0));
  if (b[0] === 0x89 && at(1, 'PNG')) return 'png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  if (at(0, 'RIFF') && at(8, 'WEBP')) return 'webp';
  return null;
}

/** Up to two letters for the fallback tile. */
export function initials(name: string): string {
  const words = name.match(/[\p{L}\p{N}]+/gu) ?? [];
  const letters = words.length > 1 ? words[0]![0]! + words[1]![0]! : (words[0] ?? '').slice(0, 2);
  return letters.toUpperCase() || '?';
}

/** A stable hue (0-359) from the game id. */
export function hueFromId(id: string): number {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
}
