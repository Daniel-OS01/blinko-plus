import { beforeEach, expect, mock, test } from 'bun:test';
import { createMemoryDb } from '../helpers/memoryDb';

const ALICE = 1, BOB = 2, CAROL = 3, NOTE = 10;
const { db, rows } = createMemoryDb([
  { noteId: NOTE, accountId: BOB, canEdit: true },
  { noteId: NOTE, accountId: CAROL, canEdit: false },
]);
mock.module('../../../prisma', () => ({ prisma: db }));
mock.module('../../../routerTrpc/config', () => ({ getGlobalConfig: async () => ({}) }));
mock.module('../../../lib/files', () => ({ FileService: {} }));
mock.module('../../../lib/helper', () => ({ SendWebhook: () => {} }));
mock.module('../../../aiServer', () => ({ AiService: {} }));
mock.module('../../../aiServer/aiModelFactory', () => ({ AiModelFactory: {} }));
const { noteRouter } = await import('../../../routerTrpc/note');
const as = (id: number) => noteRouter.createCaller({ id: String(id), sub: String(id), name: `user${id}`, role: 'user' } as any);
const noteTagIds = () => rows.tagsToNote.map(i => i.tagId).sort();
const tagPath = (tag: any): string => (tag.parent ? `${tagPath(rows.tag.find(i => i.id === tag.parent))}/` : '') + tag.name;

beforeEach(() => {
  rows.notes = [{ id: NOTE, accountId: ALICE, content: 'טקסט מקורי #עבודה/דחוף' }];
  rows.tag = [
    { id: 100, name: 'עבודה', parent: 0, accountId: ALICE },
    { id: 101, name: 'דחוף', parent: 100, accountId: ALICE },
  ];
  rows.tagsToNote = [{ noteId: NOTE, tagId: 100 }, { noteId: NOTE, tagId: 101 }];
  rows.noteHistory = [];
});

test("an edit by a shared user keeps the owner's nested tag", async () => {
  await as(BOB).upsert({ id: NOTE, content: 'טקסט של בוב #עבודה/דחוף' });
  expect(noteTagIds()).toEqual([100, 101]);
  expect(rows.tag).toHaveLength(2);
});

test('tags added or removed by a shared user are changed in the account of the owner', async () => {
  await as(BOB).upsert({ id: NOTE, content: 'טקסט של בוב #עבודה/מחר' });
  expect(rows.tag.map(tagPath).sort()).toEqual(['עבודה', 'עבודה/מחר']);
  expect(rows.tag.every(tag => tag.accountId === ALICE)).toBe(true);
  expect(noteTagIds()).toEqual(rows.tag.map(tag => tag.id).sort());
});

test('a note that already points at tags of the shared user is repaired by the next edit', async () => {
  rows.tag.push({ id: 200, name: 'עבודה', parent: 0, accountId: BOB }, { id: 201, name: 'דחוף', parent: 200, accountId: BOB });
  rows.tagsToNote = [{ noteId: NOTE, tagId: 100 }, { noteId: NOTE, tagId: 200 }, { noteId: NOTE, tagId: 201 }];
  await as(ALICE).upsert({ id: NOTE, content: 'תיקון #עבודה/דחוף' });
  expect(noteTagIds()).toEqual([100, 101]);
});

test('the owner sees the text that a shared user replaced', async () => {
  await as(BOB).upsert({ id: NOTE, content: 'טקסט של בוב' });
  const history = await as(ALICE).getNoteHistory({ noteId: NOTE });
  expect(history.map(i => i.content)).toEqual(['טקסט מקורי #עבודה/דחוף']);
});

test('history from the owner stays hidden from people the note is shared with', async () => {
  await as(ALICE).upsert({ id: NOTE, content: 'עריכה של אליס' });
  expect(await as(BOB).getNoteHistory({ noteId: NOTE })).toEqual([]);
  expect(await as(CAROL).getNoteHistory({ noteId: NOTE })).toEqual([]);
});
