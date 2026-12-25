import { expect, mock, test } from 'bun:test';

// Overlapping saves were checked on PostgreSQL. This pins the order that makes them safe.
const calls: string[] = [];
const step = <T>(name: string, value: T) => async () => { calls.push(name); return value; };
const tx = {
  $queryRaw: step('lock note', []),
  $executeRaw: async (_sql: TemplateStringsArray, owner: number) => { calls.push(`lock tags of ${owner}`); return 0; },
  notes: { findUnique: step('read note', { content: '#עבודה', accountId: 7 }) },
  tagsToNote: { findMany: step('read links', []), createMany: step('link', {}) },
  tag: { findFirst: step('read tag', null), create: step('create tag', { id: 1 }) },
};
mock.module('../../../prisma', () => ({ prisma: { $transaction: (run: any) => run(tx) } }));
const { syncNoteTags } = await import('../../../lib/noteTags');

test('the note and the tags of its owner are locked before either is read', async () => {
  await syncNoteTags(3);
  expect(calls).toEqual(['lock note', 'read note', 'lock tags of 7', 'read links', 'read tag', 'create tag', 'link']);
});
