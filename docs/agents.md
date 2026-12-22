# Agents

Agents such as Claude, ChatGPT, Claude Code and Codex can use this app through one address, over the Model Context Protocol (MCP). Settings > Agents shows the address with copy buttons, the connected agents, and the same steps as below. You need to be signed in (Settings > Account).

## Connect

`<address>` is the one in Settings > Agents. It ends in `/mcp`. Each app opens a page of My PWA Tools where you check who is asking, choose the access and tap Allow.

### Claude (web, desktop and phone)

1. On a computer, open [Claude's connectors](https://claude.ai/customize/connectors).
2. Select **Add**, then **Add custom connector**.
3. Paste the address and select **Continue**. Keep the sign-in options it detects.
4. Select **Add**, then **Connect** if it shows, and allow access.
5. In a chat, use the **+** button, then **Connectors**, to switch it on or off.

It is then also in the Claude app on your phone. The Free plan allows one custom connector. On Team and Enterprise plans an owner adds it. Source: [Claude's connector docs](https://claude.com/docs/connectors/custom/remote-mcp).

### ChatGPT (web)

1. Open [ChatGPT's plugins](https://chatgpt.com/plugins).
2. Select the plus button, then **Add custom MCP server**.
3. Enter a name. Under **Connection**, paste the address.
4. Choose OAuth if it asks how to sign in.
5. Select **I understand and want to continue**, then **Create as a plugin**, and allow access.
6. In a chat, type @ and pick it.

ChatGPT may ask before each change. OpenAI's help lists Business, Enterprise and Edu plans; other plans are not confirmed. Source: [OpenAI's guide](https://developers.openai.com/plugins/deploy/connect-chatgpt).

### Claude Code

```sh
claude mcp add --transport http --scope user my-pwa-tools <address>
```

Then type `/mcp` in Claude Code, pick my-pwa-tools and sign in. `--scope user` makes it available in all your projects. Source: [Claude Code's MCP docs](https://code.claude.com/docs/en/mcp).

### Codex

```sh
codex mcp add my-pwa-tools --url <address>
codex mcp login my-pwa-tools
```

The first command already opens the sign-in page. The second is for signing in later. Source: [Codex's MCP docs](https://learn.chatgpt.com/docs/extend/mcp?surface=cli).

## What an agent may do

| Access         | It can                                                                        |
| -------------- | ----------------------------------------------------------------------------- |
| Read only      | See boards, cards and comments                                                |
| Read and write | Also add, change, move and archive cards, write comments and change the board |

No agent can delete anything or edit your comments. What it writes shows its name with a robot mark. Access covers all of My PWA Tools, including tools added later. To change the access, disconnect the agent and connect it again.

## Troubleshooting

- **"This request has expired"**: a request lasts 30 minutes. Connect again from the app.
- **"Still checking"** after you tapped Allow: the connection is bad and your answer may have arrived already. The page goes on asking. "Check again" only asks at once; it never approves twice.
- **"Approved. Return to the app to finish"**: use the button, the app is still waiting. **"Already approved"**: all is well.
- **"This app can't connect"**: only Claude's and ChatGPT's own apps are known. Also check that the address ends in `/mcp`.
- **The agent can read but not write**: it was connected as read only.
- **The agent is refused after it worked before**: check that it is still in Settings > Agents. If not, connect it again.

## Give a new tool its agent tools

1. Add `convex/agentTools/<tool>.ts` and export a list made with `tool({ ... })` from `tool.ts`. `boards.ts` is the example.
2. Start every name with the tool's id, such as `boards_list`. Write the description for an agent that knows nothing about the app.
3. Set `writes: 'adds'`, or `'overwrites'` if it replaces content. Read-only agents never see those.
4. Offer archiving or another way back instead of deleting.
5. Add the list to `TOOLS` in `convex/mcp.ts`, and a few lines on how to use it to `INSTRUCTIONS`.

Agents only reach data on the server, so the tool has to sync first.
