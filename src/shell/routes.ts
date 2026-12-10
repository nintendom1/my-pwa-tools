export const SETTINGS_ID = 'settings';

export const hashFor = (id: string): string =>
  id === SETTINGS_ID ? '#/settings' : `#/tools/${id}`;

/** Which workspace a hash asks for. Unknown routes fall back to the first tool. */
export function parseHash(hash: string, toolIds: string[]): string {
  if (/^#\/settings\b/.test(hash)) return SETTINGS_ID;
  const id = hash.match(/^#\/tools\/([\w-]+)/)?.[1];
  return id && toolIds.includes(id) ? id : (toolIds[0] ?? SETTINGS_ID);
}
