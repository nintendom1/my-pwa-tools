# Third-party software

| Package                              | Licence    | Use                                          |
| ------------------------------------ | ---------- | -------------------------------------------- |
| echarts                              | Apache-2.0 | Treemap (tree-shaken, lazy chunk)            |
| dexie                                | Apache-2.0 | IndexedDB persistence                        |
| hash-wasm                            | MIT        | xxhash64 partial hash, BLAKE3 streaming hash |
| lucide-preact                        | ISC        | Icons                                        |
| @modelcontextprotocol/sdk, zod (dev) | MIT        | Local MCP server (`mcp/`)                    |
| ws (dev)                             | MIT        | Localhost bridge to the page                 |

Kondo (MIT), Czkawka (MIT) and the other projects named in the brief were used for **patterns only** (marker-based project detection, size → partial hash → full hash pipeline). No code was copied. Verify licences again before ever incorporating code.

All dependencies are bundled locally; nothing is loaded from a CDN.
