import { expect, mock, test } from 'bun:test';

const rows = Array.from({ length: 12 }, (_, i) => ({ id: i + 1 }));
const findMany = mock(async ({ where, take }: any) => rows.filter((r) => r.id > where.AND[1].id.gt && r.id <= where.AND[1].id.lte).slice(0, take));
mock.module('../../../prisma', () => ({ prisma: { notes: { findMany } } }));
const { noteBatches } = await import('../../../lib/notePages');

test('notes are loaded in pages by id and handed out in batches', async () => {
  const batches: number[][] = [];
  for await (const batch of noteBatches({ isRecycle: false }, 11, 3, 5)) batches.push(batch.map((n) => n.id));
  expect(batches).toEqual([[1, 2, 3], [4, 5], [6, 7, 8], [9, 10], [11]]);
  expect(findMany.mock.calls.every(([args]) => args.take === 5)).toBe(true);
});
