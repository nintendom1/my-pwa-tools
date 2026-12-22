import { MINUTE, RateLimiter } from '@convex-dev/rate-limiter';
import { components } from './_generated/api';

export const limiter = new RateLimiter(components.rateLimiter, {
  wrongSetupCode: { kind: 'fixed window', rate: 10, period: MINUTE },
  authorize: { kind: 'token bucket', rate: 20, period: MINUTE },
  /** Per agent. */
  agentRead: { kind: 'token bucket', rate: 120, period: MINUTE },
  agentWrite: { kind: 'token bucket', rate: 60, period: MINUTE },
});
