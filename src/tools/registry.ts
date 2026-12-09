import type { ComponentType } from 'preact';

export interface ToolDef {
  id: string;
  name: string;
  icon: string;
  load: () => Promise<{ default: ComponentType }>;
}

/** Add new tools here. Each tool is lazy-loaded, see docs/tool-guidelines.md. */
export const tools: ToolDef[] = [
  {
    id: 'image-cropping',
    name: 'Photo Collage',
    icon: '🖼️',
    load: () => import('./image-cropping'),
  },
];
