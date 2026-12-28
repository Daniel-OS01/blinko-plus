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

// Characters that end or change a link when written as they are: a space or a
// bracket closes a Markdown link, # and ? start another URL part, % an escape.
const unsafeInLink = /[\s()<>#?%\\"']/g;

const encodeLink = (url: string) =>
  encodeURI(url).replace(/[()#?']/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);

// Point file links at the new path of a file that was renamed or moved.
// Only the renamed paths themselves are searched for, so any character a file
// name may hold is handled. One pass: a replacement is never replaced again.
export const remapFileLinks = (content: string, renamed: Map<string, string>) => {
  const links = new Map<string, string>();
  for (const [from, to] of renamed) {
    links.set(encodeLink(from), encodeLink(to));
    // A new character that would break the link as written gets encoded.
    const breaks = to.match(unsafeInLink)?.some((char) => !from.includes(char));
    links.set(encodeURI(from), breaks ? encodeLink(to) : encodeURI(to));
    links.set(from, breaks ? encodeLink(to) : to);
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
