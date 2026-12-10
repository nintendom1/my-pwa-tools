import type { AgentCommand } from './protocol';
import type { AgentTransport } from './transport';

/** Local WebSocket to the MCP server, reconnecting quietly while it isn't running. */
export function wsTransport(url: string): AgentTransport {
  let socket: WebSocket | null = null;
  let handler: (c: AgentCommand) => void = () => {};
  let delay = 1000;
  let closed = false;

  const connect = () => {
    if (closed) return;
    socket = new WebSocket(url);
    socket.onopen = () => (delay = 1000);
    socket.onmessage = (e) => handler(JSON.parse(String(e.data)) as AgentCommand);
    socket.onclose = () => {
      window.setTimeout(connect, delay);
      delay = Math.min(delay * 2, 10_000);
    };
  };
  connect();

  return {
    onCommand: (h) => (handler = h),
    reply: (r) => socket?.readyState === WebSocket.OPEN && socket.send(JSON.stringify(r)),
    close: () => {
      closed = true;
      socket?.close();
    },
  };
}
