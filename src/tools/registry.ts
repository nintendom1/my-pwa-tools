import type { ComponentType } from 'preact';

export interface ToolModule {
  default: ComponentType;
  /** Optional: finish setting up before the tool is shown. Abort it if the signal fires. */
  prepare?: (signal: AbortSignal) => Promise<void>;
}

export interface ToolDef {
  id: string;
  name: string;
  icon: string;
  load: () => Promise<ToolModule>;
}

/** Add new tools here. Each tool is lazy-loaded, see docs/tool-guidelines.md. */
export const tools: ToolDef[] = [
  {
    id: 'image-cropping',
    name: 'Photo Collage',
    icon: '🖼️',
    load: () => import('./image-cropping'),
  },
  {
    id: 'branding',
    name: 'Branding',
    icon: '✨',
    load: () => import('./branding'),
  },
];
