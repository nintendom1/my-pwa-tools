// Commands an AI agent can call on this tool (via mcp/server.ts). They work on data first and only
// touch the view through reveal(), so "follow AI edits" can be turned off.
import { askPerson, reveal } from '../../agent/follow';
import type { ToolAgent } from '../../agent/commands';
import { boot, go, keepScan, say, showScan } from './actions';
import { agentAsk, roots, scanning, settings } from './state';
import type { Progress, Snapshot } from './types';

const TOOL = 'disk-analyzer';
const endExternalScan = () => scanning.value?.external && (scanning.value = null);

const agent: ToolAgent = {
  async getSettings() {
    await boot();
    return settings.value;
  },

  async listFolders() {
    await boot();
    return roots.value.map((r) => r.name);
  },

  // A scan is running on the local server: show its progress if we're following.
  async scanProgress({ name, progress }) {
    await boot();
    if (scanning.value && !scanning.value.external) return; // don't hide the person's own scan
    const current = scanning.value;
    const next = {
      name: String(name),
      startedAt: current?.startedAt ?? Date.now(),
      progress: (progress as Progress | undefined) ?? null,
      external: true,
    };
    // Switch to the tool once at the start; later updates don't pull the person back.
    if (current) scanning.value = next;
    else
      reveal(TOOL, () => {
        scanning.value = next;
        go('opportunities');
      });
  },

  scanFailed({ message }) {
    endExternalScan();
    reveal(TOOL, () => say(`Agent scan failed: ${String(message)}`));
  },

  async importScan({ snapshot }) {
    await boot();
    const snap = snapshot as Snapshot;
    endExternalScan();
    await keepScan(snap);
    const shown = reveal(TOOL, () => {
      showScan(snap);
      say(`Agent finished scanning ${snap.meta.rootName}.`);
    });
    return { saved: !snap.meta.demo, shown };
  },

  /** Needs a human click: browsers only open a folder picker from a user gesture. */
  async requestFolder() {
    await boot();
    if (agentAsk.value) throw new Error('A folder request is already waiting for an answer.');
    return new Promise((resolve, reject) => {
      askPerson(TOOL, () => {
        agentAsk.value = {
          done: (snap) => {
            agentAsk.value = null;
            if (snap) resolve(snap);
            else reject(new Error('The person declined to choose a folder.'));
          },
        };
      });
    });
  },

  cancelRequestFolder() {
    agentAsk.value = null;
  },
};

export default agent;
