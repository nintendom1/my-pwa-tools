/** Board data as the app, Convex and agents all see it. No browser or Convex imports in model/. */

export type Priority = 'low' | 'medium' | 'high';
export const PRIORITIES: readonly Priority[] = ['low', 'medium', 'high'];

export interface Column {
  id: string;
  name: string;
  blurb?: string;
  order: number;
}

/** A category or a card type. `color` is one of LABEL_COLORS. */
export interface Label {
  id: string;
  name: string;
  color: LabelColor;
  order: number;
}
/** The six `--seg-N` colors in styles/tokens.css, so labels follow light and dark mode. */
export const LABEL_COLORS = [1, 2, 3, 4, 5, 6] as const;
export type LabelColor = (typeof LABEL_COLORS)[number];

/** `robot`: written by an agent. The owner can switch it on or off afterwards. */
export interface Author {
  name: string;
  robot: boolean;
}

export interface Board {
  uid: string;
  name: string;
  icon: string;
  order: number;
  columns: Column[];
  categories: Label[];
  types: Label[];
  archivedAt?: number;
}

export interface CheckItem {
  id: string;
  text: string;
  done: boolean;
}

/** `file` and `thumb` are storage ids, set once uploaded; until then only this device has it. */
export interface CardImage {
  id: string;
  w: number;
  h: number;
  file?: string;
  thumb?: string;
}

export interface Card {
  uid: string;
  boardUid: string;
  title: string;
  body: string;
  /** A column that no longer exists shows as the board's first column (see columnOf). */
  columnId: string;
  order: number;
  typeId?: string;
  categoryId?: string;
  priority: Priority;
  raisedBy: Author;
  createdAt: number;
  updatedAt: number;
  checklist: CheckItem[];
  images: CardImage[];
  archivedAt?: number;
  /** Content is blanked but the row stays, so other devices learn about the deletion. */
  deletedAt?: number;
}

export interface Comment {
  uid: string;
  boardUid: string;
  cardUid: string;
  text: string;
  author: Author;
  createdAt: number;
  editedAt?: number;
  deletedAt?: number;
}
