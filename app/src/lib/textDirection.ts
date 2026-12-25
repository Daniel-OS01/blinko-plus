import { useLayoutEffect, useRef } from 'react';

export type TextDirection = 'auto' | 'rtl' | 'ltr';

export function layoutDirection(preference: TextDirection, localeDirection: 'ltr' | 'rtl') {
  return preference === 'auto' ? localeDirection : preference;
}

// Keep native first-strong behavior unless a Latin prefix masks a Hebrew majority.
export function contentDirection(text: string, preference: TextDirection): TextDirection {
  if (preference !== 'auto' || !/\p{Script=Hebrew}/u.test(text)) return preference;
  let balance = 0;
  for (const char of text) {
    if (/\p{L}/u.test(char)) balance += /\p{Script=Hebrew}/u.test(char) ? 1 : -1;
  }
  return balance > 0 ? 'rtl' : 'auto';
}

const blocks = 'p,li,ol,ul,h1,h2,h3,h4,h5,h6,blockquote,th,td,.vditor-sv > div';

function setDirection(element: Element, preference: TextDirection) {
  if (element.closest('pre:not(.vditor-reset),code,.katex')) return;
  let direction = preference;
  if (preference === 'auto' && !element.matches('ol,ul')) {
    if (element.matches('blockquote')) {
      // dir=auto skips children that carry their own dir, so mirror the first one.
      // Children are processed first, being later in document order.
      const first = element.querySelector('p,li,h1,h2,h3,h4,h5,h6');
      direction = first
        ? first.matches(':dir(rtl)') ? 'rtl' : 'ltr'
        : contentDirection(element.textContent ?? '', preference);
    } else if (element.matches('li')) {
      // dir=auto skips descendants with dir. Mirror the first paragraph for
      // loose lists, and exclude nested lists when reading tight items.
      const paragraph = element.querySelector(':scope > p');
      if (paragraph) {
        direction = paragraph.matches(':dir(rtl)') ? 'rtl' : 'ltr';
      } else {
        const text = Array.from(element.childNodes)
          .filter(node => !(node instanceof Element && node.matches('ol,ul')))
          .map(node => node.textContent).join('');
        direction = contentDirection(text, preference);
      }
    } else {
      direction = contentDirection(element.textContent ?? '', preference);
    }
  }
  if (element.getAttribute('dir') !== direction) element.setAttribute('dir', direction);
}

export function applyDirection(root: Element, direction: TextDirection) {
  const descendants = root.querySelectorAll(blocks);
  for (let i = descendants.length - 1; i >= 0; i--) setDirection(descendants[i], direction);
  if (root.matches(blocks)) setDirection(root, direction);
}

export function useTextDirection(direction: TextDirection) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    applyDirection(root, direction);
    const observer = new MutationObserver(records => {
      const changed = new Set<Element>();
      for (const record of records) {
        record.addedNodes.forEach(node => {
          if (node instanceof Element) applyDirection(node, direction);
        });
        if (direction === 'auto') {
          const target = record.target instanceof Element ? record.target : record.target.parentElement;
          const block = target?.closest(blocks);
          if (block && root.contains(block)) changed.add(block);
        }
      }
      for (const block of changed) {
        setDirection(block, direction);
        const item = block.closest('li');
        if (item && item !== block && root.contains(item)) setDirection(item, direction);
        const quote = block.closest('blockquote');
        if (quote && quote !== block && root.contains(quote)) setDirection(quote, direction);
      }
    });
    observer.observe(root, { childList: true, subtree: true, characterData: direction === 'auto' });
    return () => observer.disconnect();
  }, [direction]);
  return ref;
}
