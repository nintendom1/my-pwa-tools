import type { ComponentType } from 'preact';
import type { ToolAgent } from '../agent/commands';

export interface ToolDef {
  id: string;
  name: string;
  icon: string;
  load: () => Promise<{ default: ComponentType }>;
  /** Commands an AI agent can call, see docs/mcp.md. */
  agent?: () => Promise<{ default: ToolAgent }>;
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
    id: 'disk-analyzer',
    name: 'Disk Analyzer',
    icon: '💽',
    load: () => import('./disk-analyzer'),
    agent: import.meta.env.DEV ? () => import('./disk-analyzer/agent') : undefined,
  },
];
