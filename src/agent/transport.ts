import type { AgentCommand, AgentReply } from './protocol';

/**
 * How commands reach the page. Implement this to add another channel (for example Convex);
 * the dispatcher and the tools don't change.
 */
export interface AgentTransport {
  onCommand(handler: (c: AgentCommand) => void): void;
  reply(r: AgentReply): void;
  close(): void;
}
