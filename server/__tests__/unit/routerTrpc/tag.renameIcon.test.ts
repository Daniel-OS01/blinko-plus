import { beforeEach, describe, expect, mock, test } from 'bun:test';
import { createMemoryDb } from '../helpers/memoryDb';

/** Renames a tag through the real resolver and the real tag sync, which creates and removes the rows. */
const { db, rows } = createMemoryDb();
mock.module('../../../prisma', () => ({ prisma: db }));
mock.module('@prisma/client', () => ({ Prisma: {} }));

const { syncNoteTags } = await import('../../../lib/noteTags');
let failNoteId: number | undefined;
let failAfterText = false;
const upsert = async ({ id, content }: any) => {
  if (id === failNoteId && !failAfterText) throw new Error('save failed');
  await db.notes.update({ where: { id }, data: { content } });
  if (id === failNoteId) throw new Error('save failed');
  await syncNoteTags(id);
};
mock.module('../../../routerTrpc/_app', () => ({ userCaller: () => ({ notes: { upsert } }) }));
const builder: any = { mutation: (resolver: any) => resolver, query: (resolver: any) => resolver };
for (const name of ['input', 'output', 'use', 'meta']) builder[name] = () => builder;
mock.module('../../../middleware', () => ({
  router: (procedures: any) => procedures, authProcedure: builder, demoAuthMiddleware: {},
}));
const { tagRouter } = await import('../../../routerTrpc/tag');

const tag = (id: number, name: string, parent = 0, icon = '', sortOrder = 0) =>
  rows.tag.push({ id, name, parent, icon, sortOrder, accountId: 1 });
const note = (id: number, content: string, tagIds: number[]) => {
  rows.notes.push({ id, content, accountId: 1, type: 0 });
  for (const tagId of tagIds) rows.tagsToNote.push({ noteId: id, tagId });
};
const rename = (id: number, oldName: string, newName: string) =>
  (tagRouter as any).updateTagName({ input: { id, oldName, newName }, ctx: { id: 1 } });
const looks = () => Object.fromEntries(rows.tag.map((row) => [row.name, [row.icon ?? '', row.sortOrder ?? 0]]));

beforeEach(() => {
  for (const name of Object.keys(rows)) rows[name].length = 0;
  failNoteId = undefined;
  failAfterText = false;
});

describe('icon of a renamed tag', () => {
  test('the tag and its nested tags keep their icons and positions', async () => {
    tag(1, 'work', 0, '💼', 3); tag(2, 'urgent', 1, '🔥', 2);
    note(10, 'a #work/urgent', [1, 2]); note(11, 'b #work', [1]);
    await rename(1, 'work', 'עבודה');
    expect(rows.notes.map((row) => row.content)).toEqual(['a #עבודה/urgent', 'b #עבודה']);
    expect(looks()).toEqual({ עבודה: ['💼', 3], urgent: ['🔥', 2] });
  });

  test('a nested tag moved to another parent keeps its icon', async () => {
    tag(1, 'work', 0, '💼'); tag(2, 'urgent', 1, '🔥');
    note(10, 'a #work/urgent', [1, 2]);
    await rename(2, 'work/urgent', 'home/soon');
    expect(looks()).toEqual({ home: ['', 0], soon: ['🔥', 0] });
  });

  test('renaming onto an existing tag keeps that tag as it is and only fills a missing icon', async () => {
    tag(1, 'work', 0, '💼', 3); tag(2, 'job', 0, '🏢', 5); tag(3, 'task', 0, '', 7);
    note(10, 'a #work', [1]); note(11, 'b #job', [2]); note(12, 'c #task', [3]);
    await rename(1, 'work', 'job');
    expect(looks()).toEqual({ job: ['🏢', 5], task: ['', 7] });
    await rename(2, 'job', 'task');
    expect(looks()).toEqual({ task: ['🏢', 7] });
  });

  test.each([false, true])('a rename that fails part way can be repeated (text already saved: %p)', async (afterText) => {
    failAfterText = afterText;
    tag(1, 'work', 0, '💼');
    note(10, 'a #work', [1]); note(11, 'b #work', [1]);
    failNoteId = 11;
    await expect(rename(1, 'work', 'job')).rejects.toThrow('save failed');
    expect(looks()).toEqual({ work: ['💼', 0], job: ['💼', 0] });
    failNoteId = undefined;
    await rename(1, 'work', 'job');
    expect(looks()).toEqual({ job: ['💼', 0] });
    expect(rows.tagsToNote.map((row) => row.noteId).sort()).toEqual([10, 11]);
  });
});
