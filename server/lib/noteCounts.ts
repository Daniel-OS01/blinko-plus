import { prisma } from '../prisma';

/** Adds _count to listed notes, reading only the history rows of those notes. */
export async function withNoteCounts<T extends { id: number; comments: unknown[] }>(notes: T[]) {
  const rows = await prisma.noteHistory.groupBy({
    by: ['noteId'],
    where: { noteId: { in: notes.map((note) => note.id) } },
    _count: { _all: true },
  });
  const histories = new Map(rows.map((row) => [row.noteId, row._count._all]));
  return notes.map((note) => ({ ...note, _count: { comments: note.comments.length, histories: histories.get(note.id) ?? 0 } }));
}
