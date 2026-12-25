import { prisma } from '../prisma';
import { recordNoteHistory } from './noteHistory';
import { syncNoteTags } from './noteTags';

const MAX_ATTEMPTS = 10;

/**
 * Adds text on a new line at the end of the note as it is now, for background
 * jobs that finish long after they read the note. The write only succeeds on the
 * content it was based on, so an edit saved in between is merged, not replaced.
 * Returns the updated note, or null when there is nothing to add or no note.
 */
export async function appendToNote({ noteId, text, editorId }: { noteId: number; text: string; editorId: number }) {
  if (!text.trim()) return null;

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const current = await prisma.notes.findUnique({ where: { id: noteId } });
    if (!current) return null;
    const content = current.content ? `${current.content}\n${text}` : text;

    const updated = await prisma.$transaction(async (tx) => {
      const { count } = await tx.notes.updateMany({ where: { id: noteId, content: current.content }, data: { content } });
      if (count === 0) return null;
      await recordNoteHistory(tx, current, editorId);
      return await tx.notes.findUnique({ where: { id: noteId } });
    });

    if (updated) {
      await syncNoteTags({ noteId, ownerId: updated.accountId, content: updated.content });
      return updated;
    }
  }
  throw new Error(`Note ${noteId} kept changing while text was being added to it`);
}
