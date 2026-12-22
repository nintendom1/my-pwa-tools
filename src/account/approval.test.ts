import { describe, expect, it } from 'vitest';
import { reduce, type Event, type Standing, type State } from './approval';

const pending: Standing = {
  status: 'pending',
  clientName: 'Demo agent',
  clientHost: 'agent.example',
  redirectHost: 'agent.example',
  local: false,
};
const approved: Standing = { status: 'approved', url: 'https://agent.example/back?code=1' };
const heard = (standing: Standing): Event => ({ type: 'standing', standing });
const approve: Event = { type: 'send', answer: 'approve' };
const noReply: Event = { type: 'noReply' };

const run = (...events: Event[]) => events.reduce(reduce, { at: 'loading' } as State);
const returning = { at: 'returning', url: approved.url, approved: true, app: 'Demo agent' };
const answered = { at: 'done', url: approved.url, approved: true };

/** Everything that can still arrive late. */
const late: Event[] = [
  noReply,
  approve,
  { type: 'send', answer: 'deny' },
  { type: 'stuck' },
  { type: 'retry' },
  { type: 'signedOut' },
  { type: 'signedIn' },
  heard({ status: 'expired' }),
  heard({ status: 'done' }),
  heard({ status: 'denied', url: 'https://agent.example/back?error=access_denied' }),
  heard(pending),
];

describe('approval page', () => {
  it('goes from asking to returning', () => {
    expect(run(heard(pending))).toEqual({ at: 'ask', request: pending });
    expect(run(heard(pending), approve).at).toBe('working');
    expect(run(heard(pending), approve, heard(approved))).toEqual(returning);
  });

  it('changes nothing after approving, whatever arrives late', () => {
    for (const event of late) {
      expect(run(heard(pending), approve, heard(approved), event)).toEqual(returning);
      expect(run(heard(approved), event)).toEqual(answered);
    }
  });

  it('checks instead of failing when a reply is lost', () => {
    expect(run(heard(pending), approve, noReply).at).toBe('checking');
    expect(run(heard(pending), approve, noReply, heard(approved))).toEqual(returning);
    // The app may even have collected its access by then.
    expect(run(heard(pending), approve, noReply, heard({ status: 'done' }))).toEqual({
      at: 'done',
      approved: true,
    });
  });

  it('asks again if the answer never arrived, and still takes a late success', () => {
    const again = run(heard(pending), approve, noReply, heard(pending));
    expect(again).toEqual({ at: 'ask', request: pending, again: true });
    expect(reduce(again, heard(approved))).toEqual(returning);
    // An old check must not re-enable the buttons during the second try.
    expect(reduce(reduce(again, approve), heard(pending)).at).toBe('working');
  });

  it('never calls being offline a failure', () => {
    expect(run({ type: 'stuck' })).toEqual({ at: 'loading', stuck: true });
    expect(run(heard(pending), approve, noReply, { type: 'stuck' }).at).toBe('checking');
  });

  it('shows a second visit as already answered and does not leave', () => {
    expect(run(heard(approved))).toEqual(answered);
    expect(run(heard({ status: 'done' }))).toEqual({ at: 'done', approved: true });
  });

  it('continues after signing in on the way', () => {
    expect(run({ type: 'signedOut' }, { type: 'signedIn' }, heard(pending)).at).toBe('ask');
  });
});
