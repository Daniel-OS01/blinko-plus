import { beforeEach, expect, mock, test } from 'bun:test';

const findMany = mock(async (_query: any) => [] as any[]);
const findFirst = mock(async (_query: any) => null as any);
mock.module('../../prisma', () => ({ prisma: { notes: { findMany, findFirst } } }));
mock.module('../../aiServer', () => ({ AiService: {} }));
mock.module('../../aiServer/aiModelFactory', () => ({ AiModelFactory: {} }));
mock.module('../../lib/files', () => ({ FileService: {} }));
mock.module('../../routerTrpc/config', () => ({ getGlobalConfig: async () => ({}) }));

const { noteRouter } = await import('../../routerTrpc/note');
const { generateFeed } = await import('../../lib/helper');
const caller = noteRouter.createCaller({} as any);
const isPublic = { isShare: true, isRecycle: false, sharePassword: '' };

beforeEach(() => {
  findMany.mockClear();
  findFirst.mockClear();
});

test('the public list and feed leave out trashed notes', async () => {
  await caller.publicList({ page: 1, size: 2 });
  await generateFeed(1, 'http://localhost');
  expect(findMany).toHaveBeenCalledTimes(2);
  for (const [query] of findMany.mock.calls) expect(query.where).toMatchObject(isPublic);
});

test('public list pages and searches do not share a cached answer', async () => {
  findMany.mockImplementation(async (query: any) => [{ skip: query.skip, search: query.where.content?.contains }] as any);
  const seen = [];
  for (const input of [{ page: 3, size: 2 }, { page: 4, size: 2 }, { page: 3, size: 2, searchText: 'שלום' }]) {
    await caller.publicList(input).catch(() => {});
    seen.push(findMany.mock.calls.at(-1)![0]);
  }
  expect(seen.map((query) => query.skip)).toEqual([4, 6, 4]);
  expect(seen[2].where.content.contains).toBe('שלום');
});

test('a shared note exposes linked notes only when they are public', async () => {
  await caller.publicDetail({ shareEncryptedUrl: 'abc' });
  const { include, where } = findFirst.mock.calls[0][0];
  expect(where).toMatchObject({ isShare: true, isRecycle: false });
  expect(include.references.where.toNote).toMatchObject(isPublic);
});
