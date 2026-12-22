/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as agentTools_boards from "../agentTools/boards.js";
import type * as agentTools_tool from "../agentTools/tool.js";
import type * as agents from "../agents.js";
import type * as approvals from "../approvals.js";
import type * as auth from "../auth.js";
import type * as cleanup from "../cleanup.js";
import type * as clientDocument from "../clientDocument.js";
import type * as crons from "../crons.js";
import type * as edits from "../edits.js";
import type * as files from "../files.js";
import type * as http from "../http.js";
import type * as limits from "../limits.js";
import type * as mcp from "../mcp.js";
import type * as me from "../me.js";
import type * as oauth from "../oauth.js";
import type * as owner from "../owner.js";
import type * as secrets from "../secrets.js";
import type * as seed from "../seed.js";
import type * as setup from "../setup.js";
import type * as sync from "../sync.js";
import type * as validators from "../validators.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  "agentTools/boards": typeof agentTools_boards;
  "agentTools/tool": typeof agentTools_tool;
  agents: typeof agents;
  approvals: typeof approvals;
  auth: typeof auth;
  cleanup: typeof cleanup;
  clientDocument: typeof clientDocument;
  crons: typeof crons;
  edits: typeof edits;
  files: typeof files;
  http: typeof http;
  limits: typeof limits;
  mcp: typeof mcp;
  me: typeof me;
  oauth: typeof oauth;
  owner: typeof owner;
  secrets: typeof secrets;
  seed: typeof seed;
  setup: typeof setup;
  sync: typeof sync;
  validators: typeof validators;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  auth: import("@convex-dev/auth/_generated/component.js").ComponentApi<"auth">;
  authPasskey: import("@convex-dev/auth/components/passkey/_generated/component.js").ComponentApi<"authPasskey">;
  authUsername: import("@convex-dev/auth/components/username/_generated/component.js").ComponentApi<"authUsername">;
  rateLimiter: import("@convex-dev/rate-limiter/_generated/component.js").ComponentApi<"rateLimiter">;
};
