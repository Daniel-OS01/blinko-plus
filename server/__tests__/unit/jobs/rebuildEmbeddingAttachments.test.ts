import { test, expect, mock } from 'bun:test';

let progress: any;
const notes = [
  { id: 1, content: '', attachments: [{ path: '/api/file/only.xlsx' }] },
  { id: 2, content: 'text', attachments: [{ path: '/api/file/b.mp3' }, { path: '/api/file/b.md' }] },
  { id: 3, content: 'broken', attachments: [{ path: '/api/file/c.xlsx' }] },
  { id: 4, content: 'excluded', attachments: [] },
  { id: 5, content: 'text', attachments: [{ path: '/api/file/d.mp3' }, { path: '/api/file/down.md' }] },
  { id: 6, content: '', attachments: [{ path: '/api/file/photo.png' }] },
  { id: 7, content: '', attachments: [{ path: '/api/file/100%.md' }, { path: '/api/file/%D7%90.md' }] },
];
const embedAttachment = mock(async ({ filePath }: any) => filePath.endsWith('down.md')
  ? { ok: false, error: 'model down' }
  : filePath.endsWith('.md') ? { ok: true }
  : { ok: false, skipped: true, error: 'unsupported file type' });

const embedNote = mock(async ({ id }: any) => id === 3
  ? { ok: false, error: 'model down' }
  : id === 4 ? { ok: false, skipped: true, error: 'excluded' } : { ok: true });

mock.module('../../../prisma', () => ({
  prisma: {
    cache: {
      findUnique: async () => ({ value: structuredClone(progress) }),
      upsert: async ({ update }: any) => { progress = structuredClone(update.value); },
    },
    notes: {
      aggregate: async () => ({ _count: notes.length, _max: { id: 7 } }),
      findMany: async ({ where: { AND: [filter, { id }] } }: any) =>
        notes.filter((note) => !filter.id?.notIn.includes(note.id) && note.id > id.gt && note.id <= id.lte),
    },
  },
}));
mock.module('../../../jobs/baseScheduleJob', () => ({ BaseScheduleJob: class {} }));
mock.module('../../../routerTrpc/notification', () => ({ CreateNotification: async () => {} }));
mock.module('@shared/lib/prismaZodType', () => ({ NotificationType: {} }));
mock.module('@server/aiServer/aiModelFactory', () => ({
  AiModelFactory: { GetProvider: async () => ({ VectorStore: {} }), rebuildVectorIndex: async () => {} },
}));
mock.module('@server/aiServer', () => ({
  AiService: {
    embeddingUpsert: embedNote,
    embeddingInsertAttachments: embedAttachment,
  },
}));

const { RebuildEmbeddingJob } = await import('../../../jobs/rebuildEmbeddingJob');

test('unsupported attachments are skipped once and never block the rebuild', async () => {
  const run = () => (RebuildEmbeddingJob as any).RunTask();
  progress = { isRunning: true, isIncremental: false };
  await run();

  // One call per attachment: a skip is not retried
  expect(embedAttachment.mock.calls.map(([args]) => args.filePath)).toEqual([
    '/api/file/only.xlsx', '/api/file/b.mp3', '/api/file/b.md', '/api/file/c.xlsx',
    '/api/file/d.mp3', '/api/file/down.md', '/api/file/down.md', '/api/file/down.md', '/api/file/100%.md', '/api/file/%D7%90.md',
  ]);
  expect(progress.results.filter((r: any) => r.type === 'skip').map((r: any) => r.content)).toEqual([
    '/api/file/only.xlsx', '/api/file/b.mp3', '/api/file/c.xlsx', 'excluded', '/api/file/d.mp3', '/api/file/photo.png',
  ]);
  expect(progress.results.slice(-2).map((r: any) => r.content)).toEqual(['/api/file/100%.md', '/api/file/א.md']);
  expect(embedNote.mock.calls.filter(([args]) => args.id === 4)).toHaveLength(1);
  // Notes whose text or attachment failed stay open for a retry, the others are done
  expect(progress.processedNoteIds).toEqual([1, 2, 4, 6, 7]);
  expect(progress.failedNoteIds).toEqual([3, 5]);

  embedAttachment.mockClear();
  progress = { ...progress, isRunning: true, isIncremental: true };
  await run();
  expect(embedAttachment.mock.calls.map(([args]) => args.filePath)).toEqual([
    '/api/file/c.xlsx', '/api/file/d.mp3', '/api/file/down.md', '/api/file/down.md', '/api/file/down.md',
  ]);
}, 30000);
