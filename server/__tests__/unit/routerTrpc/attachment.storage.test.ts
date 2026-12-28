import { afterAll, beforeEach, expect, mock, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

/**
 * The attachment resolvers with the real FileService, against a temporary
 * upload directory, an in-memory bucket and an in-memory table.
 */
const directory = await mkdtemp(path.join(os.tmpdir(), 'blinko-attachment-storage-'));
let rows: any[];
let bucket: Map<string, string>;

function matches(row: any, where: any): boolean {
  return Object.entries(where).every(([key, value]: [string, any]) => {
    if (key === 'OR') return value.some((item: any) => matches(row, item));
    if (key === 'note') return !!row.note && matches(row.note, value);
    if (value?.in) return value.in.includes(row[key]);
    if (typeof value?.startsWith === 'string') return row[key].startsWith(value.startsWith);
    return row[key] === value;
  });
}
const attachments = {
  findMany: async ({ where }: any) => rows.filter(row => matches(row, where)).map(row => ({ ...row })),
  findFirst: async ({ where }: any) => rows.find(row => matches(row, where)) ?? null,
  update: async ({ where, data }: any) => Object.assign(rows.find(row => row.id === where.id), data),
  delete: async ({ where }: any) => { rows = rows.filter(row => row.id !== where.id); },
  deleteMany: async ({ where }: any) => { rows = rows.filter(row => !matches(row, where)); },
};
mock.module('../../../prisma', () => ({
  prisma: {
    attachments,
    $transaction: (work: any) => typeof work === 'function' ? work({ attachments, notes: { findMany: async () => [] } }) : Promise.all(work),
  },
}));
mock.module('@prisma/client', () => ({ Prisma: {} }));
mock.module('../../../routerTrpc/config', () => ({ getGlobalConfig: async () => ({ s3Bucket: 'fixture' }) }));
mock.module('../../../../shared/lib/pathConstant', () => ({ UPLOAD_FILE_PATH: directory, TEMP_PATH: path.join(directory, 'temp') }));
const builder: any = {
  input: () => builder,
  mutation: (resolver: any) => resolver,
  query: (resolver: any) => resolver,
};
mock.module('../../../middleware', () => ({ router: (procedures: any) => procedures, authProcedure: builder }));

const { FileService } = await import('../../../lib/files');
const { attachmentsRouter } = await import('../../../routerTrpc/attachment');
const run = (name: string, input: any) => (attachmentsRouter as any)[name]({ input, ctx: { id: 1 } });

const originalClient = FileService.getS3Client;
FileService.getS3Client = async () => ({
  config: {},
  s3ClientInstance: {
    send: async ({ constructor, input }: any) => {
      await Bun.sleep(1);
      if (constructor.name === 'CopyObjectCommand') {
        bucket.set(input.Key, bucket.get(decodeURIComponent(input.CopySource).replace('fixture/', ''))!);
      } else if (constructor.name === 'DeleteObjectCommand') {
        bucket.delete(input.Key);
      } else if (!bucket.has(input.Key)) {
        throw Object.assign(new Error('NotFound'), { $metadata: { httpStatusCode: 404 } });
      }
      return {};
    },
  },
} as any);

const onDisk = (file: string) => path.join(directory, file);
const read = (file: string) => readFile(onDisk(file), 'utf8');
const addRow = (id: number, file: string, extra: any = {}) => {
  const parts = file.split('/');
  rows.push({
    id, name: parts.at(-1), path: `/api/file/${file}`, perfixPath: parts.slice(0, -1).join(','),
    type: 'image/png', noteId: 1, accountId: 1, note: { accountId: 1 }, ...extra,
  });
};
const addFile = async (id: number, file: string, extra: any = {}) => {
  await mkdir(path.dirname(onDisk(file)), { recursive: true });
  await writeFile(onDisk(file), `content ${id}`);
  addRow(id, file, extra);
};
const paths = () => Object.fromEntries(rows.map(row => [row.id, row.path]));

beforeEach(async () => {
  rows = [];
  bucket = new Map();
  await rm(directory, { recursive: true, force: true });
  await mkdir(directory);
});
afterAll(async () => {
  FileService.getS3Client = originalClient;
  await rm(directory, { recursive: true, force: true });
});

test('two simultaneous local renames to one name keep both files', async () => {
  await addFile(1, 'a.txt'); await addFile(2, 'b.txt');
  const results = await Promise.allSettled([
    run('rename', { id: 1, newName: 'c.txt' }),
    run('rename', { id: 2, newName: 'c.txt' }),
  ]);
  expect(results.map(result => result.status)).toEqual(['fulfilled', 'rejected']);
  expect(paths()).toEqual({ 1: '/api/file/c.txt', 2: '/api/file/b.txt' });
  expect([await read('c.txt'), await read('b.txt')]).toEqual(['content 1', 'content 2']);
});

test('two simultaneous S3 renames to one name keep both files', async () => {
  for (const [id, key] of [[1, 'a.txt'], [2, 'b.txt']] as const) {
    addRow(id, key, { path: `/api/s3file/${key}` });
    bucket.set(key, `content ${id}`);
  }
  const results = await Promise.allSettled([
    run('rename', { id: 1, newName: 'c.txt' }),
    run('rename', { id: 2, newName: 'c.txt' }),
  ]);
  expect(results.map(result => result.status)).toEqual(['fulfilled', 'rejected']);
  expect(Object.fromEntries(bucket)).toEqual({ 'c.txt': 'content 1', 'b.txt': 'content 2' });
});

test('rename and move refuse a local file that has no row', async () => {
  await addFile(1, 'a.txt');
  await writeFile(onDisk('b.txt'), 'disk only');
  await mkdir(onDisk('work'));
  await writeFile(onDisk('work/a.txt'), 'disk only');
  await expect(run('rename', { id: 1, newName: 'b.txt' })).rejects.toThrow('already exists');
  await expect(run('move', { sourceIds: [1], targetFolder: 'work' })).rejects.toThrow('already exists');
  expect(paths()).toEqual({ 1: '/api/file/a.txt' });
  expect([await read('a.txt'), await read('b.txt'), await read('work/a.txt')]).toEqual(['content 1', 'disk only', 'disk only']);
});

test('rename and move refuse an S3 object that has no row', async () => {
  addRow(1, 'a.txt', { path: '/api/s3file/a.txt' });
  const before = { 'a.txt': 'content 1', 'b.txt': 'bucket only', 'work/a.txt': 'bucket only' };
  bucket = new Map(Object.entries(before));
  await expect(run('rename', { id: 1, newName: 'b.txt' })).rejects.toThrow('already exists');
  await expect(run('move', { sourceIds: [1], targetFolder: 'work' })).rejects.toThrow('already exists');
  expect(Object.fromEntries(bucket)).toEqual(before);
});

test('a rename of a missing file leaves nothing under the new name', async () => {
  addRow(1, 'a.txt');
  await expect(run('rename', { id: 1, newName: 'b.txt' })).rejects.toThrow('ENOENT');
  expect(existsSync(onDisk('b.txt'))).toBe(false);
});

test.each(['', '  ', '.', '..'])('rejects the file name "%s"', async (newName) => {
  await addFile(1, 'work/a.txt');
  await expect(run('rename', { id: 1, newName })).rejects.toThrow('Invalid file name');
  await expect(run('rename', { id: 1, newName, isFolder: true })).rejects.toThrow('Invalid file name');
  expect(paths()).toEqual({ 1: '/api/file/work/a.txt' });
});

test('a failed unlink keeps the row', async () => {
  // A directory in place of the file makes unlink fail, also for root.
  addRow(1, 'work/a.txt');
  await mkdir(onDisk('work/a.txt'), { recursive: true });
  await expect(run('delete', { id: 1 })).rejects.toThrow('Failed to delete file');
  await expect(run('delete', { isFolder: true, folderPath: 'work' })).rejects.toThrow('Failed to delete folder');
  expect(paths()).toEqual({ 1: '/api/file/work/a.txt' });
});

test('a file already missing on disk does not block deleting its folder', async () => {
  addRow(1, 'work/gone.txt'); await addFile(2, 'work/b.txt');
  await run('delete', { isFolder: true, folderPath: 'work' });
  expect(rows).toEqual([]);
  expect(existsSync(onDisk('work/b.txt'))).toBe(false);
});

test("folder rename leaves the user's file in another account's note alone", async () => {
  await addFile(1, 'work/a.txt');
  await addFile(2, 'work/b.txt', { noteId: 2, note: { accountId: 2 } });
  await addFile(3, 'work/c.txt', { noteId: null, note: null });
  await run('rename', { isFolder: true, oldFolderPath: 'work', newName: 'job' });
  expect(paths()).toEqual({ 1: '/api/file/job/a.txt', 2: '/api/file/work/b.txt', 3: '/api/file/job/c.txt' });
  expect(await read('work/b.txt')).toBe('content 2');
});
