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

const linkStart = /\/api\/(?:s3)?file\//g;
// One character as written, or a run of percent-encoded ones.
const linkUnit = /(?:%[0-9a-f]{2})+|[^]/iuy;
// A link followed by more of a file name leads to a different file. A dot
// counts only when more follows, as it may just end a sentence.
const nameContinues = /[\p{L}\p{M}\p{N}_%~+/-]|\.[\p{L}\p{N}_]/uy;

// Point file links at the new path of a file that was renamed or moved.
// Only the renamed paths themselves are searched for, so any character a file
// name may hold is handled, as is or percent-encoded. The longest path wins.
export const remapFileLinks = (content: string, renamed: Map<string, string>) => {
  if (!renamed.size) return content;
  const longest = [...renamed.keys()].reduce((length, path) => Math.max(length, path.length), 0);
  let output = '';
  let copied = 0;
  for (const { index } of content.matchAll(linkStart)) {
    if (index < copied) continue;
    let found: { from: string; end: number } | undefined;
    let decoded = '';
    linkUnit.lastIndex = index;
    for (let unit; decoded.length < longest && (unit = linkUnit.exec(content)); ) {
      const bytes = unit[0].length > 2 && unit[0].replace(/%/g, '');
      decoded += bytes ? Buffer.from(bytes, 'hex').toString() : unit[0];
      const end = linkUnit.lastIndex;
      // A % may also be part of the name itself.
      const from = [content.slice(index, end), decoded].find((path) => renamed.has(path));
      nameContinues.lastIndex = end;
      if (from && !nameContinues.test(content)) found = { from, end };
    }
    if (!found) continue;
    const link = content.slice(index, found.end);
    output += content.slice(copied, index) + renamedLink(link, found.from, renamed.get(found.from)!);
    copied = found.end;
  }
  return output + content.slice(copied);
};

function renamedLink(link: string, from: string, to: string) {
  // A new character that would break the link as written gets encoded.
  if (to.match(unsafeInLink)?.some((char) => !from.includes(char))) return encodeLink(to);
  if (link === from) return to;
  return /[()]/.test(link) ? encodeLink(to).replace(/%28/g, '(').replace(/%29/g, ')') : encodeLink(to);
}
