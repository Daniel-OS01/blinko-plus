import { afterAll, beforeEach, expect, mock, test } from 'bun:test';
import { LibSQLVector } from '@mastra/libsql';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = mkdtempSync(path.join(os.tmpdir(), 'blinko-vectors-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
// The real vector store. Only the database, the model and the file service are replaced.
const store = new LibSQLVector({ connectionUrl: `file:${path.join(dir, 'vector.db')}` });

let note: { content: string; metadata: any } | null;
let embed: (values: string[]) => Promise<void>;
mock.module('../../../prisma', () => ({
  prisma: {
    notes: { findUnique: async () => note && { ...note }, update: async () => ({}) },
    tag: { findUnique: async () => ({ name: 'private' }) },
  },
}));
const ai = await import('ai');
mock.module('ai', () => ({
  ...ai,
  embedMany: async ({ values }: any) => {
    await embed(values);
    return { embeddings: values.map(() => [1, 0]) };
  },
}));
mock.module('../../../lib/files', () => ({ FileService: { getFile: async (file: string) => ({ path: path.join(dir, path.basename(file)), isTemporary: false }) } }));
mock.module('../../../routerTrpc/notification', () => ({ CreateNotification: async () => {} }));
mock.module('../../../routerTrpc/_app', () => ({ userCaller: () => ({}) }));
mock.module('../../../jobs/rebuildEmbeddingJob', () => ({ RebuildEmbeddingJob: {} }));
// The model factory imports most of the server, which needs these names to exist.
const helpers = 'generateFeed generateTOTP generateTOTPQRCode generateToken generateUrlWithToken getNextAuthSecret getTokenFromRequest getUserFromRequest getUserFromSession getWebhookActivityType resetSequences verifyTOTP verifyToken generateApiToken SendWebhook getAllPathTags';
mock.module('@server/lib/helper', () => Object.fromEntries(helpers.split(' ').map((name) => [name, async () => []])));
mock.module('@server/lib/commentWebhook', () => ({ commentWebhookInclude: {}, sendCommentWebhook: async () => {} }));

const { AiModelFactory } = await import('../../../aiServer/aiModelFactory');
Object.assign(AiModelFactory, {
  GetProvider: async () => ({ VectorStore: store, Embeddings: {} }),
  globalConfig: async () => ({ excludeEmbeddingTagId: 5 }),
});
const { AiService } = await import('../../../aiServer');

beforeEach(async () => {
  embed = async () => {};
  note = { content: 'first', metadata: {} };
  await store.deleteIndex({ indexName: 'blinko' }).catch(() => {});
  await store.createIndex({ indexName: 'blinko', dimension: 2, metric: 'cosine' });
  await store.upsert({
    indexName: 'blinko',
    vectors: [[1, 0], [1, 0], [1, 0], [1, 0]],
    metadata: [{ id: 1, text: 'old one' }, { id: 1, text: 'old two' }, { id: 1, text: 'file', isAttachment: true }, { id: 11, text: 'other note' }],
  });
});

const texts = async () =>
  (await store.query({ indexName: 'blinko', queryVector: [1, 0], topK: 20 })).map((row) => row.metadata?.text).sort();
const save = (content: string) => {
  note = { content, metadata: {} };
  return AiService.embeddingUpsert({ id: 1, content, type: 'update', createTime: new Date() });
};
/** Holds the first embedding until released, as a slow model would. */
function slowFirst() {
  let release!: () => void;
  let started!: () => void;
  const running = new Promise<void>((resolve) => (started = resolve));
  const gate = new Promise<void>((resolve) => (release = resolve));
  let first = true;
  embed = async () => {
    if (!first) return;
    first = false;
    started();
    await gate;
  };
  return { running, release };
}

test('an edit replaces every chunk of the text and keeps attachments', async () => {
  expect(await save('new text')).toEqual({ ok: true });
  expect(await texts()).toEqual(['file', 'new text', 'other note']);
});

test('a failed embedding keeps what was searchable', async () => {
  embed = async () => { throw new Error('model down'); };
  expect(await save('new text')).toMatchObject({ ok: false });
  expect(await texts()).toEqual(['file', 'old one', 'old two', 'other note']);
});

test('the last of two overlapping saves wins, also when the first is slower', async () => {
  const slow = slowFirst();
  const first = save('version one');
  await slow.running;
  const second = save('version two');
  slow.release();
  await Promise.all([first, second]);
  expect(await texts()).toEqual(['file', 'other note', 'version two']);
});

test('excluding or deleting a note while it is being indexed leaves nothing behind', async () => {
  let slow = slowFirst();
  const first = save('secret');
  await slow.running;
  const excluded = save('secret #private');
  slow.release();
  await first;
  expect(await excluded).toMatchObject({ ok: false, skipped: true });
  expect(await texts()).toEqual(['other note']);

  slow = slowFirst();
  const running = save('soon gone');
  await slow.running;
  note = null;
  const removed = AiService.embeddingDelete({ id: 1 });
  const late = AiService.embeddingUpsert({ id: 1, content: 'soon gone', type: 'insert', createTime: new Date() });
  slow.release();
  await Promise.all([running, removed]);
  expect(await late).toMatchObject({ ok: false, skipped: true });
  expect(await texts()).toEqual(['other note']);
});

test('indexing an attachment again replaces only that attachment', async () => {
  writeFileSync(path.join(dir, 'a.md'), 'file a');
  writeFileSync(path.join(dir, 'b.md'), 'file b');
  // Indexed by an older version, which stored no path.
  await store.upsert({ indexName: 'blinko', vectors: [[1, 0], [1, 0]], metadata: ['file a', 'file c'].map((text) => ({ id: 1, text, isAttachment: true })) });
  for (const name of ['a.md', 'b.md', 'a.md']) {
    expect(await AiService.embeddingInsertAttachments({ id: 1, filePath: `/api/file/${name}` })).toEqual({ ok: true });
  }
  expect((await texts()).filter((text) => text?.startsWith('file '))).toEqual(['file a', 'file b', 'file c']);
});
