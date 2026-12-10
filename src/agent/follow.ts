// The "Follow AI Edits" seam. Agent commands do their work first; anything that changes what the
// person SEES must go through here, so following can be switched off in one place for every tool.
import { signal } from '@preact/signals';
import { currentToolId, navigate } from '../shell/router';

/** When false, agent commands still run and save data, but the view stays where the person left it. */
export const followAgent = signal(true);

function show(toolId: string, update?: () => void) {
  if (currentToolId.value !== toolId) navigate(toolId);
  update?.();
}

/** Switches to the tool and applies a view update, only while following. Returns whether it did. */
export function reveal(toolId: string, update?: () => void): boolean {
  if (!followAgent.value) return false;
  show(toolId, update);
  return true;
}

/** For commands that cannot finish without the person (a folder picker): shown even when not following. */
export function askPerson(toolId: string, update?: () => void) {
  show(toolId, update);
}
