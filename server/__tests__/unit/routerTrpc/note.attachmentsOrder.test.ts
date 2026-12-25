import { beforeEach, expect, mock, test } from 'bun:test';
import { createMemoryDb } from '../helpers/memoryDb';

const { db, rows } = createMemoryDb();
mock.module('../../../prisma', () => ({ prisma: db }));
mock.module('../../../routerTrpc/config', () => ({ getGlobalConfig: async () => ({}) }));
mock.module('../../../lib/files', () => ({ FileService: {} }));
mock.module('../../../lib/helper', () => ({ SendWebhook: () => {} }));
mock.module('../../../aiServer', () => ({ AiService: {} }));
mock.module('../../../aiServer/aiModelFactory', () => ({ AiModelFactory: {} }));
const { noteRouter } = await import('../../../routerTrpc/note');
const caller = noteRouter.createCaller({ id: '1', sub: '1', name: 'alice', role: 'user' } as any);
const orders = () => rows.attachments.map(file => file.sortOrder);

beforeEach(() => {
  rows.notes = [{ id: 16, accountId: 1 }, { id: 17, accountId: 1 }, { id: 18, accountId: 2 }];
  rows.attachments = [
    { id: 1, noteId: 16, name: 'תמונה.png', path: '/api/file/a-תמונה.png', sortOrder: 3 },
    { id: 2, noteId: 17, name: 'תמונה.png', path: '/api/file/b-תמונה.png', sortOrder: 7 },
    { id: 3, noteId: 18, name: 'תמונה.png', path: '/api/file/c-תמונה.png', sortOrder: 9 },
  ];
});

test('a path reorders that file only, not files with the same name in other notes', async () => {
  await caller.updateAttachmentsOrder({ attachments: [{ name: 'תמונה.png', path: '/api/file/a-תמונה.png', sortOrder: 0 }] });
  expect(orders()).toEqual([0, 7, 9]);
});

test("a path in another account's note is left alone", async () => {
  await caller.updateAttachmentsOrder({ attachments: [{ name: 'תמונה.png', path: '/api/file/c-תמונה.png', sortOrder: 0 }] });
  expect(orders()).toEqual([3, 7, 9]);
});

test('clients that send only a name keep working', async () => {
  await caller.updateAttachmentsOrder({ attachments: [{ name: 'תמונה.png', sortOrder: 1 }] });
  expect(orders()).toEqual([1, 1, 9]);
});
