import { useEffect, useRef } from 'react';

// Calls `fn` now and every `ms` while `enabled`; the latest `fn` is always used.
export function usePolling(fn, ms, enabled = true, deps = []) {
  const saved = useRef(fn);
  saved.current = fn;
  useEffect(() => {
    if (!enabled) return undefined;
    let cancelled = false;
    const tick = () => { if (!cancelled) saved.current(); };
    tick();
    const id = setInterval(tick, ms);
    return () => { cancelled = true; clearInterval(id); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ms, enabled, ...deps]);
}
