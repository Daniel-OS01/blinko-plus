import { beforeEach, describe, expect, mock, test } from 'bun:test';

/**
 * Folder delete, folder rename, move and file rename, run through the real
 * resolvers against an in-memory table (`rows`) and storage (`disk`).
 */
let rows: any[];
let notes: any[];
let history: any[];
let disk: Set<string>;
let failMoveFrom: string | undefined;
let failUpdateId: number | undefined;

const moveFile = async (from: string, to: string) => {
  if (from === failMoveFrom || !disk.has(from)) throw new Error(`cannot move ${from}`);
  disk.delete(from);
  disk.add(to);
};
mock.module('../../../lib/files', () => ({
  FileService: {
    moveFile,
    renameFile: (from: string, name: string) => moveFile(from, from.slice(0, from.lastIndexOf('/') + 1) + name),
    // The real deleteFile is covered in attachment.storage.test.ts.
    deleteFile: async (path: string) => {
      disk.delete(path);
      const index = rows.findIndex(row => row.path === path);
      if (index >= 0) rows.splice(index, 1);
    },
  },
}));

function matches(row: any, where: any): boolean {
  return Object.entries(where).every(([key, value]: [string, any]) => {
    if (value === undefined) return true;
    if (key === 'OR') return value.some((item: any) => matches(row, item));
    if (key === 'note') return !!row.note && matches(row.note, value);
    if (value?.in) return value.in.includes(row[key]);
    if (value?.startsWith !== undefined) {
      // Like Prisma, which does not escape LIKE wildcards.
      const like = value.startsWith.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/_/g, '.').replace(/%/g, '.*');
      return typeof row[key] === 'string' && new RegExp(`^${like}`).test(row[key]);
    }
    return row[key] === value;
  });
}
const attachments = {
  findMany: async ({ where }: any) => rows.filter(row => matches(row, where)).map(row => ({ ...row })),
  findFirst: async ({ where }: any) => rows.find(row => matches(row, where)) ?? null,
  // Lazy like a PrismaPromise: nothing runs until it is awaited.
  update: ({ where, data }: any) => ({
    then: (resolve: any, reject: any) => {
      if (where.id === failUpdateId) return reject(new Error('database error'));
      resolve(Object.assign(rows.find(row => row.id === where.id), data));
    },
  }),
  delete: async ({ where }: any) => { rows = rows.filter(row => row.id !== where.id); },
  deleteMany: async ({ where }: any) => { rows = rows.filter(row => !matches(row, where)); },
};
const tx = {
  attachments,
  notes: {
    findMany: async ({ where }: any) => notes.filter(note =>
      note.accountId === where.accountId && where.OR.some((item: any) => note.content.includes(item.content.contains))),
    findUnique: async ({ where }: any) => ({ ...notes.find(note => note.id === where.id) }),
    update: async ({ where, data }: any) => Object.assign(notes.find(note => note.id === where.id), { updatedAt: 'now' }, data),
  },
  noteHistory: {
    findFirst: async () => null,
    create: async ({ data }: any) => { history.push(data); },
  },
  $queryRaw: async () => [], // row locks
};
mock.module('../../../prisma', () => ({
  prisma: {
    attachments,
    $transaction: async (work: any) => {
      const before = structuredClone({ rows, notes, history });
      try {
        if (typeof work === 'function') return await work(tx);
        const results: any[] = [];
        for (const item of work) results.push(await item);
        return results;
      } catch (error) {
        ({ rows, notes, history } = before);
        throw error;
      }
    },
  },
}));
mock.module('@prisma/client', () => ({ Prisma: {} }));

const builder: any = {
  input: () => builder,
  mutation: (resolver: any) => resolver,
  query: (resolver: any) => resolver,
};
mock.module('../../../middleware', () => ({ router: (procedures: any) => procedures, authProcedure: builder }));

const { attachmentsRouter } = await import('../../../routerTrpc/attachment');
const run = (name: string, input: any) => (attachmentsRouter as any)[name]({ input, ctx: { id: 1 } });

const add = (id: number, folder: string, name = `f${id}.png`, extra: any = {}) => {
  const base = extra.s3 ? '/api/s3file/' : '/api/file/';
  const path = base + [...folder.split(',').filter(Boolean), name].join('/');
  rows.push({ id, name, path, perfixPath: folder, type: 'image/png', noteId: 1, accountId: 1, note: { accountId: 1 }, ...extra });
  disk.add(path);
};
const addPlaceholder = (id: number, folder: string) => {
  add(id, folder, '.folder', { type: 'folder', noteId: null, note: null });
  disk.delete(rows.at(-1).path);
};
const state = () => ({ rows: structuredClone(rows), disk: [...disk].sort() });
const folders = () => Object.fromEntries(rows.map(row => [row.id, row.perfixPath]));
const expectAgreement = () =>
  expect(rows.filter(row => row.type !== 'folder').map(row => row.path).sort()).toEqual([...disk].sort());

beforeEach(() => {
  rows = [];
  notes = [];
  history = [];
  disk = new Set();
  failMoveFrom = failUpdateId = undefined;
});

describe('folder prefix matching', () => {
  test('delete keeps siblings that share the start of the name', async () => {
    add(1, 'work'); add(2, 'work,sub'); add(3, 'workshop'); add(4, 'work 2025'); add(5, 'home,work');
    await run('delete', { isFolder: true, folderPath: 'work' });
    expect(Object.keys(folders())).toEqual(['3', '4', '5']);
    expectAgreement();
  });

  test('nested delete keeps the parent and nested siblings', async () => {
    add(1, 'work'); add(2, 'work,sub'); add(3, 'work,sub2'); add(4, 'work,sub,deep');
    await run('delete', { isFolder: true, folderPath: 'work,sub' });
    expect(Object.keys(folders())).toEqual(['1', '3']);
    expectAgreement();
  });

  test('LIKE wildcards in a folder name do not match other folders', async () => {
    add(1, 'a_b'); add(2, 'a_b,sub'); add(3, 'axb,sub'); add(4, 'axb');
    await run('delete', { isFolder: true, folderPath: 'a_b' });
    expect(Object.keys(folders())).toEqual(['3', '4']);
  });

  test('rename keeps siblings that share the start of the name', async () => {
    add(1, 'work'); add(2, 'work,sub'); add(3, 'workshop'); add(4, 'workshop,sub', 'x.png', { s3: true });
    await run('rename', { isFolder: true, oldFolderPath: 'work', newName: 'job' });
    expect(folders()).toEqual({ 1: 'job', 2: 'job,sub', 3: 'workshop', 4: 'workshop,sub' });
    expectAgreement();
  });
});

describe('folder rename', () => {
  test('$ in the new name is kept as typed, for local and S3 files', async () => {
    add(1, 'work,work', 'work'); add(2, 'work,work', 'work', { s3: true });
    await run('rename', { isFolder: true, oldFolderPath: 'work', newName: "a$&b" });
    expect(rows.map(row => [row.perfixPath, row.path])).toEqual([
      ['a$&b,work', '/api/file/a$&b/work/work'],
      ['a$&b,work', '/api/s3file/a$&b/work/work'],
    ]);
    expectAgreement();
  });

  test('a folder created in the UI is renamed with its files', async () => {
    addPlaceholder(1, 'work'); add(2, 'work'); addPlaceholder(3, 'work,sub');
    await run('rename', { isFolder: true, oldFolderPath: 'work', newName: 'job' });
    expect(rows.map(row => row.path)).toEqual(['/api/file/job/.folder', '/api/file/job/f2.png', '/api/file/job/sub/.folder']);
    expectAgreement();
  });

  test('a failed move puts the earlier files back', async () => {
    add(1, 'work'); add(2, 'work,sub'); add(3, 'work');
    failMoveFrom = '/api/file/work/f3.png';
    const before = state();
    await expect(run('rename', { isFolder: true, oldFolderPath: 'work', newName: 'job' })).rejects.toThrow('cannot move');
    expect(state()).toEqual(before);
  });

  test('a failed database update puts all files back', async () => {
    add(1, 'work'); add(2, 'work');
    failUpdateId = 2;
    const before = state();
    await expect(run('rename', { isFolder: true, oldFolderPath: 'work', newName: 'job' })).rejects.toThrow('database error');
    expect(state()).toEqual(before);
  });

  test('never overwrites a file, including one of another account', async () => {
    add(1, 'work', 'a.png'); add(2, 'job', 'a.png', { accountId: 2, note: { accountId: 2 } });
    const before = state();
    await expect(run('rename', { isFolder: true, oldFolderPath: 'work', newName: 'job' })).rejects.toThrow('already exists');
    expect(state()).toEqual(before);
  });

  test.each(['', 'a,', '..', 'a/b'])('rejects the folder name "%s"', async (newName) => {
    addPlaceholder(1, 'work');
    await expect(run('rename', { isFolder: true, oldFolderPath: 'work', newName })).rejects.toThrow('Invalid folder name');
  });
});

describe('links in notes', () => {
  const write = (id: number, content: string, accountId = 1) =>
    notes.push({ id, content, accountId, type: 0, updatedAt: 'before' });
  const texts = () => notes.map(note => note.content);
  const renameFolder = (oldFolderPath: string, newName: string) => run('rename', { isFolder: true, oldFolderPath, newName });

  test('a folder rename updates every link to its files and nothing else', async () => {
    add(1, 'work'); add(2, 'work,sub', 'b.png', { s3: true }); add(3, 'workshop');
    write(1, '![a](/api/file/work/f1.png?thumbnail=true) [b](/api/s3file/work/sub/b.png) ![c](/api/file/workshop/f3.png) work');
    write(2, 'another note: /api/file/work/f1.png.');
    write(3, 'other account /api/file/work/f1.png', 2);
    await renameFolder('work', 'עבודה');
    expect(texts()).toEqual([
      '![a](/api/file/עבודה/f1.png?thumbnail=true) [b](/api/s3file/עבודה/sub/b.png) ![c](/api/file/workshop/f3.png) work',
      'another note: /api/file/עבודה/f1.png.',
      'other account /api/file/work/f1.png',
    ]);
  });

  test('the replaced text goes to the history and the note keeps its update time', async () => {
    add(1, 'work');
    write(1, '/api/file/work/f1.png'); write(2, '/api/file/other.png');
    await renameFolder('work', 'job');
    expect(history).toEqual([expect.objectContaining({ noteId: 1, content: '/api/file/work/f1.png', version: 1 })]);
    expect(notes.map(note => note.updatedAt)).toEqual(['before', 'before']);
  });

  test('a name with spaces gives a working Markdown link, also after a second rename', async () => {
    add(1, 'work', 'a (1).png');
    write(1, '![a](/api/file/work/a%20(1).png) ![a](/api/file/work/a%20%281%29.png)');
    await renameFolder('work', 'my #1 work');
    const link = '/api/file/my%20%231%20work/a%20%281%29.png';
    expect(decodeURIComponent(link)).toBe(rows[0].path);
    expect(texts()).toEqual([`![a](${link}) ![a](${link})`]);
    await renameFolder('my #1 work', 'job');
    expect(texts()).toEqual(['![a](/api/file/job/a%20%281%29.png) ![a](/api/file/job/a%20%281%29.png)']);
  });

  test('every valid way to encode a link is recognised', async () => {
    add(1, 'ע', 'my a&b.png');
    write(1, '/api/file/ע/my%20a&b.png /api/file/%d7%a2/my%20a%26b.png /api/file/%D7%A2/my%20a%26b.png');
    await renameFolder('ע', 'job');
    expect(texts()).toEqual([Array(3).fill('/api/file/job/my%20a&b.png').join(' ')]);
  });

  test('a file rename and a move update the links too', async () => {
    add(1, 'work');
    write(1, '![a](/api/file/work/f1.png)');
    await run('rename', { id: 1, newName: 'x.png' });
    expect(texts()).toEqual(['![a](/api/file/work/x.png)']);
    await run('move', { sourceIds: [1], targetFolder: '' });
    expect(texts()).toEqual(['![a](/api/file/x.png)']);
  });

  test('a failed rename leaves the links as they were', async () => {
    add(1, 'work'); add(2, 'work');
    write(1, '/api/file/work/f1.png');
    failUpdateId = 2;
    await expect(renameFolder('work', 'job')).rejects.toThrow('database error');
    expect(texts()).toEqual(['/api/file/work/f1.png']);
    expect(history).toEqual([]);
  });
});

describe('folder delete', () => {
  test('removes the placeholder of an empty folder', async () => {
    addPlaceholder(1, 'work'); addPlaceholder(2, 'work,sub'); addPlaceholder(3, 'workshop');
    await run('delete', { isFolder: true, folderPath: 'work' });
    expect(Object.keys(folders())).toEqual(['3']);
  });

  test('only touches rows of the account', async () => {
    add(1, 'work', undefined, { accountId: 2, note: { accountId: 2 } });
    add(2, 'work', undefined, { accountId: 1, note: { accountId: 2 } });
    add(3, 'work', undefined, { noteId: null, note: null });
    await run('delete', { isFolder: true, folderPath: 'work' });
    expect(Object.keys(folders())).toEqual(['1', '2']);
  });
});

describe('single file', () => {
  test('rename changes the file name, not a folder with the same text', async () => {
    add(1, 'report', 'report');
    await run('rename', { id: 1, newName: 'final' });
    expect(rows[0]).toMatchObject({ name: 'final', path: '/api/file/report/final' });
    expectAgreement();
  });

  test('a failed database update puts the renamed file back', async () => {
    add(1, 'work');
    failUpdateId = 1;
    const before = state();
    await expect(run('rename', { id: 1, newName: 'x.png' })).rejects.toThrow('database error');
    expect(state()).toEqual(before);
  });

  test('a request without an id touches nothing', async () => {
    add(1, 'work');
    const before = state();
    await expect(run('delete', { isFolder: true, folderPath: '' })).rejects.toThrow('not found');
    await expect(run('rename', { newName: 'x.png' })).rejects.toThrow('not found');
    expect(state()).toEqual(before);
  });

  test('a single delete still succeeds', async () => {
    add(1, 'work'); addPlaceholder(2, 'work');
    await run('delete', { id: 1 });
    await run('delete', { id: 2 });
    expect(state()).toEqual({ rows: [], disk: [] });
  });
});

test('move of two files with one name fails without losing either', async () => {
  add(1, 'a', 'x.png'); add(2, 'b', 'x.png');
  const before = state();
  await expect(run('move', { sourceIds: [1, 2], targetFolder: 'c' })).rejects.toThrow('already exists');
  expect(state()).toEqual(before);
});
