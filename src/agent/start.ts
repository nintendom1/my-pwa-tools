// Connects the page to the local MCP server. Imported only in development builds (see main.tsx).
import { dispatch } from './commands';
import { AGENT_PORT } from './protocol';
import { wsTransport } from './wsTransport';

export function startAgent() {
  const port = Number(new URLSearchParams(location.search).get('agentPort')) || AGENT_PORT;
  const transport = wsTransport(`ws://127.0.0.1:${port}`);
  transport.onCommand(({ id, command, args }) => {
    dispatch(command, args).then(
      (data) => transport.reply({ type: 'result', id, ok: true, data }),
      (e: unknown) =>
        transport.reply({ type: 'result', id, ok: false, error: (e as Error).message }),
    );
  });
}
