/**
 * Lets a tool ask the shell to confirm before the owner leaves it (tool change, Back, hash edit,
 * page close). The state is plain signals so it can be tested without a DOM.
 */
import { signal } from '@preact/signals';

export interface LeaveGuard {
  message?: string;
  /** Runs after the owner chooses to leave and before the navigation continues (e.g. save sync). */
  beforeLeave?: () => Promise<void> | void;
  /** The navigator of the pane the tool is in: only leaving that one asks. */
  owner?: object;
}

export interface LeaveRequest {
  message?: string;
  resolve: (leave: boolean) => void;
}

let guard: LeaveGuard | null = null;
/** One confirmation at a time: from the modal opening until a Leave has finished saving. */
let busy = false;
/** Read by LeaveDialog: non-null while a confirmation is waiting for an answer. */
export const leaveRequest = signal<LeaveRequest | null>(null);

const onBeforeUnload = (e: BeforeUnloadEvent) => {
  e.preventDefault();
  e.returnValue = '';
};

/** `true` or an options object guards; `false` releases. Call it again with the same value freely. */
export function setLeaveGuard(active: boolean | LeaveGuard): void {
  const was = guard !== null;
  guard = active ? (active === true ? {} : active) : null;
  if (typeof window === 'undefined') return;
  if (guard && !was) window.addEventListener('beforeunload', onBeforeUnload);
  if (!guard && was) window.removeEventListener('beforeunload', onBeforeUnload);
}

/** `owner`: ask about that pane only. */
export const isGuarded = (owner?: object): boolean =>
  guard !== null && (!owner || !guard.owner || guard.owner === owner);

/**
 * Resolves true when leaving is fine (no guard, or the owner chose Leave and the tool's
 * `beforeLeave` finished), false when the owner stays or another confirmation is in flight.
 */
export function confirmLeave(owner?: object): Promise<boolean> {
  if (!guard || !isGuarded(owner)) return Promise.resolve(true);
  if (busy) return Promise.resolve(false);
  busy = true;
  const g = guard;
  return new Promise<boolean>((resolve) => {
    leaveRequest.value = {
      message: g.message,
      resolve: (leave) => {
        leaveRequest.value = null;
        if (!leave) {
          busy = false;
          return resolve(false);
        }
        void (async () => {
          try {
            await g.beforeLeave?.();
          } finally {
            // The guard stays until the tool really goes away (it releases it on unmount), so a
            // cancelled or failed navigation leaves the game protected.
            busy = false;
            resolve(true);
          }
        })();
      },
    };
  });
}
