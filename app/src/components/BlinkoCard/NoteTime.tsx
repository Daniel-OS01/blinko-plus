import { useSyncExternalStore } from 'react';
import { observer } from 'mobx-react-lite';
import { useTranslation } from 'react-i18next';
import { BaseStore } from '@/store/baseStore';
import { compactTime, getDisplayTime } from '@/lib/helper';
import { RootStore } from '@/store';
import { BlinkoStore } from '@/store/blinkoStore';
import type { Note } from '@shared/lib/types';

// Share one clock across the feed. Only the relative labels need to re-render.
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval>;
function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) timer = setInterval(() => listeners.forEach(fn => fn()), 30000);
  return () => {
    listeners.delete(listener);
    if (!listeners.size) clearInterval(timer);
  };
}
const idle = () => () => {};
const tick = () => Math.floor(Date.now() / 30000);

export const NoteTime = observer(({ note }: { note: Note }) => {
  const { i18n } = useTranslation();
  const relative = RootStore.Get(BlinkoStore).config.value?.timeFormat === 'relative';
  useSyncExternalStore(relative ? subscribe : idle, tick);
  const full = getDisplayTime(note.createdAt, note.updatedAt);
  if (!relative || !RootStore.Get(BaseStore).compactNoteTime.value) return <>{full}</>;
  const label = compactTime(note.updatedAt ?? note.createdAt, i18n.resolvedLanguage || i18n.language);
  return <bdi className="text-[11px] leading-tight" title={full} aria-label={full}>{label || full}</bdi>;
});
