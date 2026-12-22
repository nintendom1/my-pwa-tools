import { useEffect, useRef, useState } from 'preact/hooks';
import { Canceled, Problem } from './account';
import { session } from './client';

const plain = (e: unknown): string =>
  e instanceof Problem ? e.message : 'Something went wrong. Try again.';

/** One action at a time, with what to disable and what to show when it fails. */
export function useTask() {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const running = useRef(false);
  /** True if it worked. A closed passkey prompt is neither success nor an error. */
  const run = async (name: string, work: () => Promise<unknown>): Promise<boolean> => {
    if (running.current) return false;
    running.current = true;
    setBusy(name);
    setError('');
    try {
      await work();
      return true;
    } catch (e) {
      if (!(e instanceof Canceled)) setError(plain(e));
      return false;
    } finally {
      running.current = false;
      setBusy(null);
    }
  };
  return { busy, error, run };
}

/**
 * Something read from the server while signed in, and again when the owner returns to the app:
 * connecting an agent, for example, happens somewhere else.
 */
export function useAnswer<T>(read: () => Promise<T>) {
  const [value, setValue] = useState<T | null>(null);
  const [error, setError] = useState('');
  const latest = useRef(0);
  const reload = async () => {
    const mine = ++latest.current;
    try {
      const next = await read();
      if (mine !== latest.current) return;
      setValue(next);
      setError('');
    } catch (e) {
      if (mine === latest.current) setError(plain(e));
    }
  };
  const signedIn = session.value === 'in';
  useEffect(() => {
    if (!signedIn) return;
    void reload();
    const back = () => document.visibilityState === 'visible' && void reload();
    document.addEventListener('visibilitychange', back);
    return () => {
      latest.current++;
      document.removeEventListener('visibilitychange', back);
    };
  }, [signedIn]);
  return { value, error, reload };
}
