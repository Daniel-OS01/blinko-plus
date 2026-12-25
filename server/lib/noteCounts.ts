import { prisma } from '../prisma';

// Postgres accepts 32767 values in one query.
const CHUNK = 10000;

/** Adds _count to listed notes, reading only the history rows of those notes. */
export async function withNoteCounts<T extends { id: number; comments: unknown[] }>(notes: T[]) {
  const histories = new Map<number, number>();
  for (let start = 0; start < notes.length; start += CHUNK) {
    const rows = await prisma.noteHistory.groupBy({
      by: ['noteId'],
      where: { noteId: { in: notes.slice(start, start + CHUNK).map((note) => note.id) } },
      _count: { _all: true },
    });
    for (const row of rows) histories.set(row.noteId, row._count._all);
  }
  return notes.map((note) => ({ ...note, _count: { comments: note.comments.length, histories: histories.get(note.id) ?? 0 } }));
}
