import { afterAll, beforeEach, expect, mock, spyOn, test } from 'bun:test';
import { LibSQLVector } from '@mastra/libsql';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

mock.module('../../../prisma', () => ({ prisma: {} }));
const { AiModelFactory } = await import('../../../aiServer/aiModelFactory');

const dir = mkdtempSync(path.join(os.tmpdir(), 'blinko-vectors-'));
const store = new LibSQLVector({ connectionUrl: `file:${path.join(dir, 'vector.db')}` });
spyOn(AiModelFactory, 'GetProvider').mockResolvedValue({ VectorStore: store } as any);
afterAll(() => rmSync(dir, { recursive: true, force: true }));

beforeEach(async () => {
  await store.deleteIndex({ indexName: 'blinko' }).catch(() => {});
  await store.createIndex({ indexName: 'blinko', dimension: 2, metric: 'cosine' });
  await store.upsert({
    indexName: 'blinko',
    vectors: [[1, 0], [1, 0], [1, 0], [1, 0]],
    metadata: [{ id: 1, text: 'first' }, { id: 1, text: 'second' }, { id: 1, text: 'file', isAttachment: true }, { id: 11, text: 'other note' }],
  });
});

const texts = async () =>
  (await store.query({ indexName: 'blinko', queryVector: [1, 0], topK: 10 })).map((row) => row.metadata?.text).sort();

test('deleting a note removes all of its chunks and nothing else', async () => {
  expect(await AiModelFactory.queryAndDeleteVectorById(1)).toEqual({ success: true, deleted: 3 });
  expect(await texts()).toEqual(['other note']);
});

test('indexing a note again keeps its attachments', async () => {
  await AiModelFactory.queryAndDeleteVectorById(1, { keepAttachments: true });
  expect(await texts()).toEqual(['file', 'other note']);
});
