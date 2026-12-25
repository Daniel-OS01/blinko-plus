import { expect, mock, test } from 'bun:test';

const groupBy = mock(async (_args: any) => [{ noteId: 1, _count: { _all: 3 } }]);
mock.module('../../../prisma', () => ({ prisma: { noteHistory: { groupBy } } }));
const { withNoteCounts } = await import('../../../lib/noteCounts');

test('counts are read only for the listed notes and keep the response shape', async () => {
  const result = await withNoteCounts([{ id: 1, comments: [{}, {}] }, { id: 2, comments: [] }]);
  expect(groupBy.mock.calls[0]![0].where).toEqual({ noteId: { in: [1, 2] } });
  expect(result.map((n) => n._count)).toEqual([{ comments: 2, histories: 3 }, { comments: 0, histories: 0 }]);
});

test('a very long list stays under the query parameter limit', async () => {
  groupBy.mockClear();
  const notes = Array.from({ length: 40000 }, (_, id) => ({ id, comments: [] }));
  expect(await withNoteCounts(notes)).toHaveLength(40000);
  const sizes = groupBy.mock.calls.map(([args]) => args.where.noteId.in.length);
  expect(Math.max(...sizes)).toBeLessThan(32767);
  expect(sizes.reduce((sum, size) => sum + size, 0)).toBe(40000);
});
