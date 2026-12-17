import type { EditorStore } from './editorStore';

export function createLeaveGuard(
  store: Pick<EditorStore, 'noteType' | 'references' | 'files' | 'metadata'>,
  isSaving: () => boolean,
  confirmDiscard: () => boolean,
) {
  // Text has a per-note draft. Other edits live only in this editor instance.
  const snapshot = () => JSON.stringify([
    store.noteType, store.references, store.files.map(file => file.preview), store.metadata,
  ]);
  const original = snapshot();
  return () => !isSaving() && (snapshot() === original || confirmDiscard());
}
