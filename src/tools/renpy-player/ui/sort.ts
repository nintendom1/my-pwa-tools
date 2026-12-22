// Library ordering and the persisted view choice (pure).
import type { GameRecord } from '../types';

export type SortKey = 'recent' | 'name' | 'added' | 'size';
export type ViewMode = 'grid' | 'list';
export interface ViewPrefs {
  view: ViewMode;
  sort: SortKey;
}

export const SORTS: { key: SortKey; label: string }[] = [
  { key: 'recent', label: 'Recently played' },
  { key: 'name', label: 'Name' },
  { key: 'added', label: 'Date added' },
  { key: 'size', label: 'Size' },
];

export const DEFAULT_PREFS: ViewPrefs = { view: 'grid', sort: 'recent' };

export const displayName = (g: GameRecord): string => g.title ?? g.name;

const byId = (a: GameRecord, b: GameRecord) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const byName = (a: GameRecord, b: GameRecord) =>
  displayName(a).localeCompare(displayName(b), undefined, { sensitivity: 'base', numeric: true });

/** Never mutates its input. Recently played puts never-played games last, newest import first. */
export function sortGames(games: GameRecord[], key: SortKey): GameRecord[] {
  const cmp: Record<SortKey, (a: GameRecord, b: GameRecord) => number> = {
    recent: (a, b) => (b.lastPlayedAt ?? 0) - (a.lastPlayedAt ?? 0) || b.importedAt - a.importedAt,
    name: byName,
    added: (a, b) => b.importedAt - a.importedAt,
    size: (a, b) => b.size - a.size,
  };
  return [...games].sort((a, b) => cmp[key](a, b) || byName(a, b) || byId(a, b));
}

export function parseViewPrefs(raw: string | null): ViewPrefs {
  try {
    const v = JSON.parse(raw ?? '') as Partial<ViewPrefs> | null;
    return {
      view: v?.view === 'list' ? 'list' : 'grid',
      sort: SORTS.some((s) => s.key === v?.sort) ? (v!.sort as SortKey) : DEFAULT_PREFS.sort,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}
