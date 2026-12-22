/**
 * What the approval page shows, as a pure function of what happened. The rule that matters: only a
 * definite answer from the server may look like a failure, and nothing can undo a success.
 */
import type { FunctionReturnType } from 'convex/server';
import type { api } from '../../convex/_generated/api';

/** The server's answer, the same shape from every call. */
export type Standing = FunctionReturnType<typeof api.approvals.read>;
export type Request = Extract<Standing, { status: 'pending' }>;
export type Answer = 'approve' | 'deny';

export type State =
  /** `stuck`: no answer after several tries. Offers to try again, claims nothing. */
  | { at: 'loading'; stuck?: boolean }
  | { at: 'signedOut' }
  /** `again`: a first try did not reach the server. */
  | { at: 'ask'; request: Request; again?: boolean }
  | { at: 'working'; request: Request; answer: Answer }
  /** The answer was sent but no reply came: asking whether it arrived. */
  | { at: 'checking'; request: Request; stuck?: boolean }
  | { at: 'expired' }
  // Final: no event leaves these.
  | { at: 'returning'; url: string; approved: boolean; app: string }
  /** Answered before. With `url`, the app is still waiting for the owner to come back. */
  | { at: 'done'; approved: boolean; url?: string }
  | { at: 'failed'; reason: string };

export type Event =
  | { type: 'standing'; standing: Standing }
  | { type: 'send'; answer: Answer }
  /** A call failed or took too long. That says nothing about whether it worked. */
  | { type: 'noReply' }
  | { type: 'stuck' }
  | { type: 'retry' }
  | { type: 'signedOut' }
  | { type: 'signedIn' };

export function reduce(state: State, event: Event): State {
  if (state.at === 'returning' || state.at === 'done' || state.at === 'failed') return state;
  switch (event.type) {
    case 'standing':
      return settle(state, event.standing);
    case 'send':
      return state.at === 'ask'
        ? { at: 'working', request: state.request, answer: event.answer }
        : state;
    case 'noReply':
      return state.at === 'working' ? { at: 'checking', request: state.request } : state;
    case 'stuck':
      return state.at === 'loading' || state.at === 'checking' ? { ...state, stuck: true } : state;
    case 'retry':
      return state.at === 'loading' || state.at === 'checking' ? { ...state, stuck: false } : state;
    case 'signedOut':
      return state.at === 'expired' ? state : { at: 'signedOut' };
    case 'signedIn':
      return state.at === 'signedOut' ? { at: 'loading' } : state;
  }
}

function settle(state: State, standing: Standing): State {
  switch (standing.status) {
    case 'pending':
      if (state.at === 'loading') return { at: 'ask', request: standing };
      if (state.at === 'checking') return { at: 'ask', request: standing, again: true };
      return state; // a late reply to an earlier check, while a new answer is on its way
    case 'approved':
    case 'denied': {
      const approved = standing.status === 'approved';
      // Nothing was asked on this visit, so this is a reload or a second visit: don't jump away.
      if (state.at === 'loading' || !('request' in state))
        return { at: 'done', approved, url: standing.url };
      return { at: 'returning', url: standing.url, approved, app: state.request.clientName };
    }
    case 'done':
      return { at: 'done', approved: true };
    case 'expired':
      return { at: 'expired' };
  }
}
