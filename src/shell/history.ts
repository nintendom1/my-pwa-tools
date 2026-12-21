/**
 * Keeps the URL and a navigator in step. A pending navigation occupies exactly one history entry,
 * so Back (or Cancel) abandons it without leaving the app or piling up duplicates.
 */
import { isPending, type Navigator } from './navigation';
import { hashFor, parseHash } from './routes';

export interface HistoryHost {
  hash: () => string;
  push: (hash: string) => void;
  replace: (hash: string) => void;
  back: () => void;
  onChange: (fn: () => void) => void;
}

export function bindHistory<M>(nav: Navigator<M>, host: HistoryHost, toolIds: string[]) {
  /** hash of the entry we added ourselves for the navigation in flight */
  let pushed: string | null = null;

  const sync = () => {
    if (host.hash() !== pushed) pushed = null;
    nav.request(parseHash(host.hash(), toolIds));
  };
  host.onChange(sync);

  const cancel = () => {
    const committed = nav.state.peek().current?.id;
    if (!nav.cancel() || !committed) return;
    if (pushed !== null && host.hash() === pushed) {
      pushed = null;
      host.back();
    } else {
      host.replace(hashFor(committed));
    }
  };

  return {
    start: sync,
    cancel,
    navigate(id: string) {
      const s = nav.state.peek();
      const hash = hashFor(id);
      if (isPending(s.status)) {
        if (id === s.current?.id) return cancel();
        // Supersede in place rather than stacking another entry.
        if (pushed !== null) pushed = hash;
        host.replace(hash);
        sync();
      } else if (id === s.current?.id) {
        return;
      } else {
        pushed = hash;
        host.push(hash);
      }
    },
  };
}
