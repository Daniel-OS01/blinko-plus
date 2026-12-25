import { reaction } from 'mobx';
import { useLayoutEffect, useRef } from 'react';
import type { Snapshot } from '@/store/noteAutosave';
import type { EditorStore } from './editorStore';

export type Autosave = {
  stage(data: Snapshot): boolean;
  flush(): void;
  finish(): void;
  // Shows links that arrive after the editor opened.
  links?(show: (merge: (shown: number[]) => number[]) => void): void;
};

export function useAutosave(store: EditorStore, actions: Autosave | undefined,
  change: ((value: string) => void) | undefined, initial: string,
  guard: { current: () => boolean } | undefined, uploading: () => void) {
  const latest = useRef(actions);
  latest.current = actions;
  const last = useRef(initial);
  const dirty = useRef(false);
  const safe = useRef(true);
  const showingLinks = useRef(false);

  function capture(value?: string, force = false) {
    if (!latest.current) return;
    const text = value ?? store.vditor?.getValue();
    if (text === undefined || (!force && text === last.current)) return;
    if (store.sending && text === '' && !dirty.current) return;
    last.current = text;
    dirty.current = true;
    change?.(text);
    const label = store.mode === 'create' ? store.currentTagLabel : '';
    safe.current = latest.current.stage({
      content: label && text.trim() && !text.trimEnd().endsWith(label) ? text + '\n\n' + label + ' ' : text,
      type: store.noteType,
      references: [...store.references],
      metadata: store.metadata,
      attachments: store.files.filter(f => f.uploadPromise.value).map(f => ({
        name: f.name, size: f.size, type: f.type, path: f.uploadPromise.value
      }))
    });
  }

  const enabled = !!actions;
  useLayoutEffect(() => {
    if (!enabled) return;
    latest.current?.links?.(merge => {
      // Links that were already there are not a user change, so showing them starts no save.
      showingLinks.current = true;
      store.references = merge([...store.references]);
      showingLinks.current = false;
      if (store.references.length) store.noteListByIds.call({ ids: store.references });
    });
  }, [enabled, store]);

  useLayoutEffect(() => {
    if (!enabled) return;
    const flush = () => {
      if (dirty.current) capture();
      latest.current?.flush();
    };
    const hidden = () => { if (document.visibilityState === 'hidden') flush(); };
    const leave = () => {
      flush();
      if (store.files.some(file => !file.uploadPromise.value)) {
        uploading();
        return false;
      }
      return safe.current;
    };
    if (guard) guard.current = leave;
    window.addEventListener('pagehide', flush);
    window.addEventListener('blur', flush);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      if (guard) guard.current = () => true;
      window.removeEventListener('pagehide', flush);
      window.removeEventListener('blur', flush);
      document.removeEventListener('visibilitychange', hidden);
      flush();
      latest.current?.finish();
    };
  }, [enabled, guard, store]);

  const editor = store.vditor;
  useLayoutEffect(() => {
    if (!enabled || !editor) return;
    // Ignore normalization while mounting. Only user changes start a new save.
    last.current = editor.getValue();
    const dispose = reaction(() => JSON.stringify([
      store.references, store.noteType, store.metadata,
      store.files.map(f => f.uploadPromise.value),
    ]), () => {
      if (!store.sending && !showingLinks.current && store.vditor === editor) capture(undefined, true);
    });
    return dispose;
  }, [enabled, editor, store]);

  return {
    input: () => capture(),
    sharedText: (text: string) => capture(text, true),
    change: (value: string) => {
      if (enabled) capture(store.vditor?.getValue() ?? value);
      else change?.(value);
    },
    reset: () => { dirty.current = false; last.current = ''; safe.current = true; },
  };
}
