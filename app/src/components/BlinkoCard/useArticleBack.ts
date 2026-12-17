import { useEffect, useId, useRef } from 'react';

// An article is a portal over the current route. Give Back one step to dismiss it.
export function useArticleBack(canLeave: () => boolean, close: () => void) {
  const id = useId();
  const mounted = useRef(false);
  const actions = useRef({ canLeave, close });
  actions.current = { canLeave, close };

  useEffect(() => {
    mounted.current = true;
    const url = location.href;
    const ownsEntry = () => history.state?.blinkoArticle === id;
    const enter = () => history.pushState({ ...history.state, blinkoArticle: id }, '', url);
    if (!ownsEntry()) enter();

    const back = (event: PopStateEvent) => {
      // Returning from a child dialog lands on our entry and must only close the dialog.
      if (location.href !== url || ownsEntry()) return;
      event.stopImmediatePropagation();
      if (actions.current.canLeave()) actions.current.close();
      else enter();
    };
    window.addEventListener('popstate', back, true);
    return () => {
      window.removeEventListener('popstate', back, true);
      // Button close and save unmount the portal without consuming its history entry.
      mounted.current = false;
      queueMicrotask(() => {
        if (!mounted.current && ownsEntry() && location.href === url) history.back();
      });
    };
  }, [id]);
}
