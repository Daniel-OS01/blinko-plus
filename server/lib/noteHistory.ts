import type { notes, Prisma } from '@prisma/client';

type ReplacedNote = Pick<notes, 'id' | 'content' | 'type' | 'isArchived' | 'isTop' | 'isShare' | 'isRecycle'>;

/** Stores the replaced content of a note as its next history version. */
export async function recordNoteHistory(tx: Prisma.TransactionClient, note: ReplacedNote, editorId: number) {
  const latestVersion = await tx.noteHistory.findFirst({
    where: { noteId: note.id },
    orderBy: { version: 'desc' },
    select: { version: true },
  });

  await tx.noteHistory.create({
    data: {
      noteId: note.id,
      content: note.content,
      version: (latestVersion?.version || 0) + 1,
      accountId: editorId,
      metadata: {
        type: note.type,
        isArchived: note.isArchived,
        isTop: note.isTop,
        isShare: note.isShare,
        isRecycle: note.isRecycle,
      },
    },
  });
}
