import { useEffect, useRef } from 'react';

/** Calls fn immediately and then every `ms` milliseconds while mounted. */
export function usePoll(fn: () => Promise<void> | void, ms: number, deps: unknown[] = []) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    let stop = false;
    let t: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        await ref.current();
      } catch {
        /* keep polling */
      }
      if (!stop) t = setTimeout(tick, ms);
    };
    void tick();
    return () => {
      stop = true;
      clearTimeout(t);
    };
  }, deps);
}
