import type { Prisma } from '@prisma/client';

// Everything a restored note needs beyond its content, tags and attachments.
export const backupNoteFields = {
  isArchived: true,
  isRecycle: true,
  isShare: true,
  isTop: true,
  isReviewed: true,
  sharePassword: true,
  shareEncryptedUrl: true,
  shareExpiryDate: true,
  shareMaxView: true,
  shareViewCount: true,
  metadata: true,
  sortOrder: true,
  createdAt: true,
  updatedAt: true,
  type: true,
} as const satisfies Prisma.notesSelect;

// Older backups do not record the password or expiry, so whether the share was
// protected is unknown. Such a note stays private instead of becoming public.
export const canRestoreShare = (note: any) =>
  note.isShare === true && typeof note.sharePassword === 'string' && note.shareExpiryDate !== undefined;

export function restoredNoteData(note: any, keepShare: boolean): Prisma.notesUncheckedUpdateInput {
  return {
    isArchived: note.isArchived,
    isRecycle: note.isRecycle,
    isTop: note.isTop,
    isReviewed: note.isReviewed,
    metadata: note.metadata ?? undefined,
    sortOrder: note.sortOrder,
    createdAt: note.createdAt,
    updatedAt: note.updatedAt,
    ...(keepShare ? {
      isShare: true,
      sharePassword: note.sharePassword,
      shareEncryptedUrl: note.shareEncryptedUrl,
      shareExpiryDate: note.shareExpiryDate,
      shareMaxView: note.shareMaxView,
      shareViewCount: note.shareViewCount,
    } : { isShare: false }),
  };
}

// Point file links at the new name of a file that was renamed on extraction.
// Only the renamed paths themselves are searched for, so any character a file
// name may hold is handled. One pass: a replacement is never replaced again.
export const remapFileLinks = (content: string, renamed: Map<string, string>) => {
  const links = new Map<string, string>();
  for (const [from, to] of renamed) {
    links.set(from, to);
    links.set(encodeURI(from), encodeURI(to));
  }
  if (!links.size) return content;
  const keys = [...links.keys()]
    .sort((a, b) => b.length - a.length)
    .map((key) => key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  // A match followed by more of a file name is a link to a different file. A
  // dot counts only when more follows, as it may just end a sentence.
  const pattern = new RegExp(`(?:${keys.join('|')})(?![\\p{L}\\p{M}\\p{N}_%~+/-]|\\.[\\p{L}\\p{N}_])`, 'gu');
  return content.replace(pattern, (link) => links.get(link)!);
};
