import { afterAll, beforeEach, expect, mock, test } from 'bun:test';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import AdmZip from 'adm-zip';

const root = await mkdtemp(path.join(os.tmpdir(), 'blinko-restore-'));
const files = path.join(root, 'files');
const pgdump = path.join(root, 'pgdump');
afterAll(() => rm(root, { recursive: true, force: true }));

// Minimal in-memory database, enough for the queries the backup job makes.
let db: { accounts: any[]; notes: any[]; attachments: any[]; noteReference: any[] };
const pick = (row: any, select: any) =>
  Object.fromEntries(Object.keys(select).filter((key) => key in row).map((key) => [key, row[key]]));
const matches = (row: any, where: any = {}) => Object.entries(where).every(([key, value]) => row[key] === value);
const createMany = (rows: () => any[]) => async ({ data }: any) => {
  for (const item of data) {
    if (item.id !== undefined && rows().some((row) => row.id === item.id)) continue;
    rows().push({ id: Math.max(0, ...rows().map((row) => row.id)) + 1, ...item });
  }
};
const prisma: any = {
  cache: { upsert: async () => {} },
  accounts: {
    findFirst: async ({ where }: any) => db.accounts.find((row) => matches(row, where)) ?? null,
    create: async ({ data }: any) => { const row = { id: db.accounts.length + 100, ...data }; db.accounts.push(row); return row; },
  },
  notes: {
    findMany: async ({ select }: any) => db.notes.map((note) => pick({
      ...note,
      account: db.accounts.find((account) => account.id === note.accountId),
      attachments: db.attachments.filter((file) => file.noteId === note.id),
      references: db.noteReference.filter((ref) => ref.fromNoteId === note.id),
    }, select)),
    findFirst: async ({ where }: any) => db.notes.find((row) => matches(row, where)) ?? null,
    update: async ({ where, data }: any) => {
      const row = db.notes.find((note) => note.id === where.id);
      for (const [key, value] of Object.entries(data)) if (value !== undefined) row[key] = value;
      return row;
    },
  },
  attachments: { findMany: async () => db.attachments, createMany: createMany(() => db.attachments) },
  noteReference: { createMany: createMany(() => db.noteReference) },
  $transaction: async (run: any) => run(prisma),
};
const defaults = {
  isArchived: false, isRecycle: false, isShare: false, isTop: false, isReviewed: false, sharePassword: '',
  shareEncryptedUrl: null, shareExpiryDate: null, shareMaxView: 0, shareViewCount: 0, sortOrder: 0, metadata: null,
};
const upserts: any[] = [];

mock.module('../../../../shared/lib/pathConstant', () => ({ UPLOAD_FILE_PATH: files, TEMP_PATH: path.join(files, 'temp'), DBBAKUP_PATH: pgdump, ROOT_PATH: root }));
mock.module('../../../prisma', () => ({ prisma }));
mock.module('../../../lib/files', () => ({ FileService: {} }));
mock.module('../../../routerTrpc/_app', () => ({ createCaller: (ctx: any) => ({ notes: { upsert: async (input: any) => {
  upserts.push(input);
  const row = { ...defaults, id: Math.max(0, ...db.notes.map((note) => note.id)) + 1, accountId: ctx.id,
    content: input.content, type: input.type, isTop: !!input.isTop, isShare: !!input.isShare, createdAt: new Date(), updatedAt: new Date() };
  db.notes.push(row);
  return row;
} } }) }));
mock.module('../../../routerTrpc/notification', () => ({ CreateNotification: async () => {} }));
mock.module('../../../routerTrpc/config', () => ({ getGlobalConfig: async () => ({}) }));
mock.module('../../../lib/helper', () => ({ resetSequences: async () => {} }));
mock.module('../../../jobs/baseScheduleJob', () => ({ BaseScheduleJob: class {} }));
const { DBJob } = await import('../../../jobs/dbjob');

const stamp = '2024-01-02T03:04:05.000Z';
const expiry = '2030-01-01T00:00:00.000Z';
const note = (id: number, content: string, extra: any = {}) =>
  ({ ...defaults, id, accountId: 1, content, type: 0, createdAt: stamp, updatedAt: stamp, ...extra });
const byContent = (text: string) => db.notes.find((row) => row.accountId === 50 && row.content.startsWith(text));

async function backup() {
  await rm(root, { recursive: true, force: true });
  await mkdir(files, { recursive: true });
  await mkdir(pgdump, { recursive: true });
  await writeFile(path.join(files, 'pic.png'), 'from backup');
  db = {
    accounts: [{ id: 1, name: 'dana', password: 'hash', role: 'superadmin' }],
    notes: [
      note(11, 'פעיל ![תמונה](/api/file/pic.png)', { type: 1, isTop: true, isReviewed: true, sortOrder: 4, metadata: { a: 1 } }),
      note(12, 'ארכיון', { isArchived: true }),
      note(13, 'אשפה', { isRecycle: true }),
      note(14, 'סיסמה', { isShare: true, sharePassword: '123456', shareEncryptedUrl: 'tokpass1', shareMaxView: 5, shareViewCount: 2 }),
      note(15, 'תפוגה', { isShare: true, shareEncryptedUrl: 'tokexp01', shareExpiryDate: expiry }),
    ],
    attachments: [{ id: 8, name: 'pic.png', path: '/api/file/pic.png', size: '11', type: 'image/png', noteId: 11, accountId: 1, metadata: null, isShare: false, sharePassword: '' }],
    noteReference: [{ id: 1, fromNoteId: 11, toNoteId: 13, createdAt: stamp }],
  };
  await (DBJob as any).RunTask();
  // Read into memory: the target instance reuses this directory.
  return new AdmZip(await readFile(path.join(files, 'blinko_export.bko')));
}

async function restore(zip: AdmZip) {
  const file = path.join(pgdump, 'upload.zip');
  zip.writeZip(file);
  // The target already uses the backup's note id, attachment id and file path.
  await writeFile(path.join(files, 'pic.png'), 'belongs to someone else');
  db = {
    accounts: [{ id: 1, name: 'other', role: 'user' }, { id: 50, name: 'dana', role: 'superadmin' }],
    notes: [note(11, 'של מישהו אחר')],
    attachments: [{ id: 8, name: 'pic.png', path: '/api/file/pic.png', noteId: 11, accountId: 1 }],
    noteReference: [],
  };
  const results: any[] = [];
  for await (const result of DBJob.RestoreDB(file, {} as any)) results.push(result);
  expect(results.filter((result) => result.type === 'error')).toEqual([]);
}

beforeEach(() => { upserts.length = 0; });

test('a restored note keeps its flags, timestamps, share protection and references', async () => {
  await restore(await backup());
  expect(byContent('פעיל')).toMatchObject({ type: 1, isTop: true, isReviewed: true, sortOrder: 4, metadata: { a: 1 }, isShare: false, createdAt: stamp, updatedAt: stamp });
  expect(byContent('ארכיון')).toMatchObject({ isArchived: true, isRecycle: false, updatedAt: stamp });
  expect(byContent('אשפה')).toMatchObject({ isRecycle: true });
  expect(byContent('סיסמה')).toMatchObject({ isShare: true, sharePassword: '123456', shareEncryptedUrl: 'tokpass1', shareMaxView: 5, shareViewCount: 2 });
  expect(byContent('תפוגה')).toMatchObject({ isShare: true, sharePassword: '', shareEncryptedUrl: 'tokexp01', shareExpiryDate: expiry });
  expect(db.noteReference).toMatchObject([{ fromNoteId: byContent('פעיל').id, toNoteId: byContent('אשפה').id }]);
  // Never public, even briefly, before the protection is in place.
  expect(upserts.some((input) => input.isShare)).toBe(false);
});

test('an attachment is restored next to one that uses the same id and path', async () => {
  await restore(await backup());
  const [existing, restored] = db.attachments;
  expect(db.attachments).toHaveLength(2);
  expect(existing).toMatchObject({ id: 8, path: '/api/file/pic.png', noteId: 11, accountId: 1 });
  expect(restored).toMatchObject({ name: 'pic.png', noteId: byContent('פעיל').id, accountId: 50 });
  expect(await readFile(path.join(files, 'pic.png'), 'utf8')).toBe('belongs to someone else');
  expect(await readFile(path.join(files, path.basename(restored.path)), 'utf8')).toBe('from backup');
  expect(byContent('פעיל').content).toBe(`פעיל ![תמונה](${restored.path})`);
});

test('a backup that does not record share protection restores shared notes as private', async () => {
  const zip = await backup();
  const data = JSON.parse(zip.readAsText('pgdump/bak.json'));
  for (const item of data.notes) {
    for (const key of ['sharePassword', 'shareEncryptedUrl', 'shareExpiryDate', 'shareMaxView', 'shareViewCount', 'isRecycle', 'isReviewed', 'metadata', 'sortOrder']) delete item[key];
  }
  zip.updateFile('pgdump/bak.json', Buffer.from(JSON.stringify(data)));
  await restore(zip);
  expect(db.notes).toHaveLength(6);
  expect(db.notes.filter((row) => row.isShare)).toEqual([]);
  expect(byContent('ארכיון').isArchived).toBe(true);
});
