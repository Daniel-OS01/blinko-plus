import { useLayoutEffect, useRef } from 'react';

export type TextDirection = 'auto' | 'rtl' | 'ltr';

export function layoutDirection(preference: TextDirection, localeDirection: 'ltr' | 'rtl') {
  return preference === 'auto' ? localeDirection : preference;
}

const blocks = 'p,li,ol,ul,h1,h2,h3,h4,h5,h6,blockquote,th,td,.vditor-sv > div';

export function applyDirection(root: Element, direction: TextDirection) {
  function setDirection(element: Element) {
    if (element.matches(blocks) && !element.closest('pre:not(.vditor-reset),code,.katex')) {
      element.setAttribute('dir', direction);
    }
  }
  setDirection(root);
  root.querySelectorAll(blocks).forEach(setDirection);
}

export function useTextDirection(direction: TextDirection) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    applyDirection(root, direction);
    // Vditor replaces blocks during edits. Native dir=auto tracks text changes itself.
    const observer = new MutationObserver(records => {
      for (const record of records) {
        record.addedNodes.forEach(node => {
          if (node instanceof Element) applyDirection(node, direction);
        });
      }
    });
    observer.observe(root, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [direction]);
  return ref;
}
