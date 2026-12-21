import type { ComponentType } from 'preact';

import type { ToolOffline } from '../shell/offline/types';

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
          // TODO(A1): the built worker chunk is `assets/heic.worker-<hash>.js`; a plain
          // `new URL(...)` here gets inlined as a data: URL by Vite, so it cannot be used.
          urls: () => Promise.resolve([]),
        },
      ],
      storage: { idbKeyPrefixes: ['image-cropping/'] },
    },
  },
  {
    id: 'branding',
    name: 'Branding',
    icon: '✨',
    load: () => import('./branding'),
  },
];
