// The wire format between the agent server (mcp/) and the page. JSON only and id-based, so any
// transport can carry it: a local WebSocket today, Convex later.

export const AGENT_PORT = 8765;

/** Server → page. `command` is `shell.<name>` or `<toolId>.<name>`. */
export interface AgentCommand {
  type: 'command';
  id: string;
  command: string;
  args: Record<string, unknown>;
}

/** Page → server. */
export type AgentReply =
  | { type: 'result'; id: string; ok: true; data: unknown }
  | { type: 'result'; id: string; ok: false; error: string };
