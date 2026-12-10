# Agent control (MCP)

An AI agent can drive My PWA Tools through a local [MCP](https://modelcontextprotocol.io) server: open a tool, add folders, scan them, and watch the page update. **Local development only**; none of it is in the production build.

```
Agent ──stdio──> mcp/server.ts ──ws://127.0.0.1:8765──> the page from `npm run dev` (src/agent/)
```

## Setup

1. `npm run dev` and open the app.
2. Register the server with your agent. The repo's `.mcp.json` does this for agents started in the repo (restart the agent session afterwards):

   ```json
   { "command": "node", "args": ["--import", "tsx", "mcp/server.ts", "--allow", "."] }
   ```

3. Add one `--allow <folder>` per folder the agent may scan by path (or set `MY_PWA_TOOLS_ALLOW`, separated by `;`). Keep personal paths out of the committed `.mcp.json`; put them in your own agent config.

| Option           | Meaning                                                                                                                             |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `--allow <dir>`  | Folder (and everything under it) the server may read. Repeatable. Without it, path scanning is off.                                 |
| `--port <n>`     | Bridge port (default 8765). For another port, open the app with `?agentPort=<n>`.                                                   |
| `--origin <url>` | Page origin allowed to connect (default `http://localhost:5173`).                                                                   |
| `--playwright`   | Open a Chromium on the app, so an agent can test with nobody at the keyboard. Add `--headed` to watch. Needs `npm run dev` running. |
| `--url <url>`    | App URL for `--playwright`.                                                                                                         |

## Tools

| Tool                                   | Does                                                               |
| -------------------------------------- | ------------------------------------------------------------------ |
| `app_status`                           | Page connected? Current tool, follow state, allowed folders        |
| `select_tool`                          | Open a tool (`disk-analyzer`)                                      |
| `set_follow`                           | Whether the page follows agent actions                             |
| `disk_add_folder`, `disk_list_folders` | Manage the folders for this session                                |
| `disk_scan`                            | Scan a folder by path; works with or without a page open           |
| `disk_request_folder`                  | Ask you to pick a folder in the page (browsers require your click) |
| `disk_load_demo`                       | Load the demo drive                                                |
| `disk_get_results`                     | Totals and largest findings, filterable by category or verdict     |
| `app_screenshot`                       | Only with `--playwright`                                           |

There are no tools that delete, move or write files.

## Privacy and safety

- Tool results contain file paths and sizes, and **they are sent to the AI model your agent uses**. The page itself still sends nothing anywhere.
- The server reads only inside `--allow` folders (checked after resolving links) and never follows symlinks or junctions during a scan.
- The bridge listens on `127.0.0.1` only and rejects other web origins.

## Follow AI edits

`src/agent/follow.ts` is the single place an agent action may change what the person sees:

- `reveal(toolId, update)`: switch to the tool and apply a view update, only while `followAgent` is true.
- `askPerson(toolId, update)`: for steps that can't finish without the person; always shown.

Commands must do their data work **first**, outside `reveal`, so they behave the same with following off. A future "Follow AI Edits" feature only needs UI for the `followAgent` signal (and any highlighting inside `reveal`).

## Giving another tool commands

1. Create `src/tools/<id>/agent.ts` that default-exports a `ToolAgent` (command name → handler).
2. Add `agent: import.meta.env.DEV ? () => import('./<id>/agent') : undefined` to its entry in `src/tools/registry.ts`.
3. Register matching MCP tools in `mcp/server.ts`, calling `pageRequest('<id>.<command>', args)`.

## Adding Convex (or another channel) later

The page depends only on `AgentTransport` (`src/agent/transport.ts`) and the server only on `BrowserBridge` (`mcp/bridge.ts`); messages are the id-based JSON in `src/agent/protocol.ts`. Note that a finished scan can be many megabytes, so a Convex channel should put it in file storage, not in a single document. A deployed page would also need authentication, which the localhost bridge doesn't.

## Testing

`npm run mcp:test` starts its own dev server, MCP server and browser, and exercises every tool on a temporary folder.
