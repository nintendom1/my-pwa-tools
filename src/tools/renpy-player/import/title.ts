// Title from the export's index.html, read as text only. The HTML is never parsed into a document.
const MAX = 80;

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

function decode(s: string): string {
  return s.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 31 && n < 0x10ffff && (n < 0xd800 || n > 0xdfff)
        ? String.fromCodePoint(n)
        : ' ';
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

/** Plain-text title, or null. No markup survives: output never contains `<` or `>`. */
export function extractTitle(html: string): string | null {
  const m = /<title\b[^>]*>([\s\S]*?)<\/title\s*>/i.exec(html.slice(0, 65536));
  if (!m) return null;
  const text = decode(m[1]!.replace(/<[^>]*>/g, ''))
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f<>\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX)
    .replace(/[\ud800-\udbff]$/, '')
    .trim();
  return text || null;
}
