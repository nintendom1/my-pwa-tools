import type { ComponentType } from 'preact';

import { reset as resetBoards } from '../boards/store';
import type { ToolOffline } from '../shell/offline/types';
import { RUNTIME_BYTES, RUNTIME_CACHE_NAME } from './renpy-player/runtime';

export interface ToolModule {
  default: ComponentType;
  /** Optional: finish setting up before the tool is shown. Abort it if the signal fires. */
  prepare?: (signal: AbortSignal) => Promise<void>;
  /** Optional: called after the tool's stored data was cleared, so it does not re-save stale state. */
  resetState?: () => Promise<void>;
}

export interface ToolDef {
  id: string;
  name: string;
  icon: string;
  /** Optional: which menu section lists it. Without one it is under Tools. */
  section?: 'fun';
  load: () => Promise<ToolModule>;
  /** Optional: what the tool fetches on demand and where it stores data (offline pane). */
  offline?: ToolOffline;
}

/** Add new tools here. Each tool is lazy-loaded, see docs/tool-guidelines.md. */
export const tools: ToolDef[] = [
  {
    id: 'image-cropping',
    name: 'Photo Collage',
    icon: '🖼️',
    load: () => import('./image-cropping'),
    offline: {
      extras: [
        {
          id: 'heic-decoder',
          label: 'HEIC decoder',
          cacheName: 'heic-decoder',
          // The built worker chunk's name has a hash, so ask the HEIC module for it.
          urls: () => import('./image-cropping/heic/heic').then((m) => m.heicWorkerUrls()),
        },
      ],
      storage: { idbKeyPrefixes: ['image-cropping/'] },
    },
  },
  {
    id: 'renpy-player',
    name: "Ren'Py Player",
    icon: '🎮',
    section: 'fun',
    load: () => import('./renpy-player'),
    offline: {
      extras: [
        {
          id: 'renpy-runtime',
          label: "Ren'Py engine",
          cacheName: RUNTIME_CACHE_NAME,
          urls: () => import('./renpy-player/player/host').then((m) => m.runtimeUrls()),
          approxBytes: RUNTIME_BYTES,
        },
      ],
      storage: {
        opfsDirs: ['renpy-player'],
        idbKeyPrefixes: ['renpy-player/'],
        localStorageKeys: [
          'renpy-player/session',
          'renpy-player/ack',
          'renpy-player/log',
          'renpy-player/view',
          'renpy-player/rotate-hint',
          'renpy-player/keep-asked',
          'renpy-player/open',
        ],
        idbDatabasePrefixes: ['renpy-player-game-'],
      },
    },
  },
  {
    id: 'branding',
    name: 'Branding',
    icon: '✨',
    load: () => import('./branding'),
  },
  {
    id: 'fill-in-the-blank',
    name: 'Fill in the blank',
    icon: '✏️',
    section: 'fun',
    load: () => import('./fill-in-the-blank'),
  },
];

/** Everything the "Offline and storage" pane lists: the tools, and Boards, which is not one. */
export const offlineEntries: (Omit<ToolDef, 'load'> & {
  load: () => Promise<Pick<ToolModule, 'resetState'>>;
})[] = [
  ...tools,
  {
    id: 'boards',
    name: 'Boards',
    icon: '📋',
    load: () => Promise.resolve({ resetState: resetBoards }),
    offline: { storage: { idbKeyPrefixes: ['boards/'] } },
  },
];
