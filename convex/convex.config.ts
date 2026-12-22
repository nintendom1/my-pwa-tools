import { defineApp } from 'convex/server';
import { v } from 'convex/values';
import auth from '@convex-dev/auth/convex.config.js';
import authPasskey from '@convex-dev/auth/components/passkey/convex.config.js';
import authUsername from '@convex-dev/auth/components/username/convex.config.js';
import rateLimiter from '@convex-dev/rate-limiter/convex.config.js';

const app = defineApp({
  env: {
    /** Where the app is served, path included. Passkeys and pictures work only from its origin. */
    SITE_URL: v.string(),
    /** Makes agents' codes and tokens. At least 32 random characters; changing it ends no access. */
    AGENT_SECRET: v.string(),
  },
});
app.use(auth);
app.use(authPasskey);
app.use(authUsername);
app.use(rateLimiter);

export default app;
