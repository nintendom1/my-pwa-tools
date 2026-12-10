// Routes an agent command to the shell or to a tool's `agent` module (see ToolDef in the registry).
import { currentToolId, navigate } from '../shell/router';
import { tools } from '../tools/registry';
import { followAgent } from './follow';

export type AgentHandler = (args: Record<string, unknown>) => unknown;
/** What a tool's agent module default-exports: command name → handler. */
export type ToolAgent = Record<string, AgentHandler>;

const shell: ToolAgent = {
  status: () => ({
    currentTool: currentToolId.value,
    following: followAgent.value,
    tools: tools.map((t) => ({ id: t.id, name: t.name, agentCommands: !!t.agent })),
  }),
  // An explicit request to switch tool is honoured even when not following.
  selectTool: ({ tool }) => {
    if (!tools.some((t) => t.id === tool)) throw new Error(`Unknown tool "${String(tool)}"`);
    navigate(String(tool));
    return { currentTool: tool };
  },
  setFollow: ({ enabled }) => {
    followAgent.value = !!enabled;
    return { following: followAgent.value };
  },
};

export async function dispatch(command: string, args: Record<string, unknown>): Promise<unknown> {
  const dot = command.indexOf('.');
  const scope = command.slice(0, dot);
  const name = command.slice(dot + 1);
  const agent =
    scope === 'shell' ? shell : (await tools.find((t) => t.id === scope)?.agent?.())?.default;
  const handler = agent?.[name];
  if (!handler) throw new Error(`Unknown command "${command}"`);
  return handler(args);
}
