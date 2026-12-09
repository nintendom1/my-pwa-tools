import { signal } from '@preact/signals';
import { tools } from '../tools/registry';

const parse = (): string => {
  const m = location.hash.match(/^#\/tools\/([\w-]+)/);
  const id = m?.[1];
  return tools.some((t) => t.id === id) ? (id as string) : (tools[0]?.id ?? '');
};

export const currentToolId = signal(parse());
window.addEventListener('hashchange', () => (currentToolId.value = parse()));

export function navigate(id: string): void {
  location.hash = `#/tools/${id}`;
}
