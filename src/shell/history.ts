/**
 * Keeps the URL and a navigator in step. A pending navigation occupies exactly one history entry,
 * so Back (or Cancel) abandons it without leaving the app or piling up duplicates.
 */
import { confirmLeave, isGuarded } from './leaveGuard';
import { isPending, type Navigator } from './navigation';
import { hashFor, parseBoardHash, parseHash } from './routes';

export interface HistoryHost {
  hash: () => string;
  push: (hash: string) => void;
  replace: (hash: string) => void;
  back: () => void;
  onChange: (fn: () => void) => void;
  /** Optional: move through history; with `index`/`stamp` lets a declined Back keep its entry. */
  go?: (delta: number) => void;
  /** Position stamped on the current entry, or null for an entry we have not seen. */
  index?: () => number | null;
  stamp?: (index: number) => void;
}

/**
 * `nav` is whichever navigator owns the address right now. `ids` lists the workspaces that exist
 * right now, the fallback first. `show` carries out a request, normally by passing it on.
 */
export function bindHistory<M>(
  nav: () => Navigator<M>,
  host: HistoryHost,
  ids: () => string[],
  show: (id: string) => void = (id) => nav().request(id),
) {
  /** hash of the entry we added ourselves for the navigation in flight */
  let pushed: string | null = null;

  /** Position of the entry we are showing; lets a declined Back/forward be undone in place. */
  let curIdx = 0;
  /** Set just before we move history ourselves after the owner chose Leave: skip the guard once. */
  let allowNext = false;
  const canTrack = () => Boolean(host.go && host.index && host.stamp);

  /** Record where we are, stamping entries created by a push so every entry has a position. */
  const track = () => {
    if (!canTrack()) return;
    const i = host.index!();
    if (i === null) {
      curIdx += 1;
      host.stamp!(curIdx);
    } else curIdx = i;
  };

  const sync = () => {
    const hash = host.hash();
    const current = nav().state.peek().current?.id;
    const allowed = allowNext;
    allowNext = false;
    if (!allowed && isGuarded(nav()) && current && parseHash(hash, ids()) !== current) {
      // Back, forward or a hand-edited hash while a tool must not be left silently: undo the move
      // (in place, so no history entry is lost), ask, and follow it only if the owner leaves.
      pushed = null;
      const landed = canTrack() ? host.index!() : null;
      const undo = landed === null ? -1 : curIdx - landed;
      if (canTrack() && undo !== 0) host.go!(undo);
      else host.replace(hashFor(current));
      void confirmLeave(nav()).then((leave) => {
        if (!leave) return;
        if (canTrack() && undo !== 0) {
          allowNext = true;
          host.go!(-undo);
        } else {
          allowNext = true;
          host.replace(hash);
          sync();
        }
      });
      return;
    }
    if (hash !== pushed) pushed = null;
    track();
    const id = parseHash(hash, ids());
    // A board that is gone gives up its address; if it comes back, opening it must change the hash.
    if (parseBoardHash(hash) && id === ids()[0]) host.replace(hashFor(id));
    show(id);
  };
  host.onChange(sync);

  const cancel = () => {
    const committed = nav().state.peek().current?.id;
    if (!nav().cancel() || !committed) return;
    if (pushed !== null && host.hash() === pushed) {
      pushed = null;
      host.back();
    } else {
      host.replace(hashFor(committed));
    }
  };

  return {
    start: () => {
      if (canTrack()) {
        curIdx = host.index!() ?? 0;
        host.stamp!(curIdx);
      }
      sync();
    },
    cancel,
    /** The workspaces changed: leave the current one if it no longer exists. */
    recheck: () => {
      allowNext = true;
      sync();
    },
    /** `confirmed`: the owner already chose Leave for this change, so the guard must not ask again. */
    navigate(id: string, confirmed = false) {
      const s = nav().state.peek();
      const hash = hashFor(id);
      if (isPending(s.status)) {
        if (id === s.current?.id) return cancel();
        // Supersede in place rather than stacking another entry.
        if (pushed !== null) pushed = hash;
        host.replace(hash);
        allowNext = confirmed;
        sync();
      } else if (id === s.current?.id) {
        return;
      } else {
        pushed = hash;
        allowNext = confirmed;
        host.push(hash);
      }
    },
  };
}
