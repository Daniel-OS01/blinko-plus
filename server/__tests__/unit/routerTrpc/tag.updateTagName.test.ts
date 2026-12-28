import { describe, test, expect, mock, beforeEach } from 'bun:test';

/**
 * Renaming a tag sends full paths, while a tag row holds one path segment under its parent.
 * Saving the notes moves the links, so the resolver must not write the path into a row that is left.
 * Prisma is replaced with a small in-memory store so the real resolver in `routerTrpc/tag.ts` runs.
 */
type Tag = { id: number; name: string; parent: number; accountId: number };
let tags: Tag[] = [];
let notes: { id: number; content: string; type: number; accountId: number }[] = [];
let links: { noteId: number; tagId: number }[] = [];

const matches = (tag: Tag, { tagsToNote, ...where }: any) =>
  Object.entries(where).every(([key, value]) => (tag as any)[key] === value) &&
  (!tagsToNote || !links.some((l) => l.tagId === tag.id));

const prisma = {
  tag: {
    findFirst: mock(async ({ where }: any) => tags.find((i) => matches(i, where)) ?? null),
    findMany: mock(async ({ where }: any) => tags.filter((i) => matches(i, where))),
    create: mock(async ({ data }: any) => {
      const tag = { id: Math.max(...tags.map((i) => i.id)) + 1, ...data };
      tags.push(tag);
      return tag;
    }),
    update: mock(async ({ where, data }: any) => Object.assign(tags.find((i) => matches(i, where))!, data)),
    updateMany: mock(async ({ where, data }: any) => {
      tags.filter((i) => matches(i, where)).forEach((i) => Object.assign(i, data));
    }),
  },
  notes: {
    findMany: mock(async ({ where }: any) =>
      notes.filter((i) => where.id.in.includes(i.id) && i.accountId === where.accountId),
    ),
  },
  tagsToNote: {
    findMany: mock(async ({ where }: any) => links.filter((l) => l.tagId === where.tagId)),
  },
};
// Stands in for the note save. Each test sets the rows and links as that save leaves them.
const upsert = mock(async ({ id, content }: any) => {
  notes.find((i) => i.id === id)!.content = content;
});
mock.module('../../../prisma', () => ({ prisma }));
mock.module('@prisma/client', () => ({ Prisma: {} }));
mock.module('../../../routerTrpc/_app', () => ({ userCaller: () => ({ notes: { upsert } }) }));

function createProcedureBuilder(): any {
  const builder: any = {};
  const self = () => builder;
  builder.input = self;
  builder.output = self;
  builder.use = self;
  builder.meta = self;
  builder.mutation = (resolver: any) => ({ _resolver: resolver });
  builder.query = (resolver: any) => ({ _resolver: resolver });
  return builder;
}
mock.module('../../../middleware', () => ({
  router: (procedures: any) => procedures,
  authProcedure: createProcedureBuilder(),
  publicProcedure: createProcedureBuilder(),
  demoAuthMiddleware: {},
}));

const { tagRouter } = await import('../../../routerTrpc/tag');
const rename = (id: number, oldName: string, newName: string) =>
  (tagRouter as any).updateTagName._resolver({ input: { id, oldName, newName }, ctx: { id: 1 } });
const rows = () => tags.map(({ id, name, parent }) => [id, name, parent]);

describe('tags updateTagName', () => {
  beforeEach(() => {
    tags = [
      { id: 1, name: 'עבודה', parent: 0, accountId: 1 },
      { id: 2, name: 'פרויקט', parent: 1, accountId: 1 },
    ];
    notes = [{ id: 10, content: 'n #עבודה/פרויקט', type: 0, accountId: 1 }];
    links = [{ noteId: 10, tagId: 1 }, { noteId: 10, tagId: 2 }];
  });

  test('saving a nested tag unchanged keeps the tag tree', async () => {
    const before = rows();
    await rename(2, 'עבודה/פרויקט', 'עבודה/פרויקט');
    expect(rows()).toEqual(before);
    expect(notes[0]!.content).toBe('n #עבודה/פרויקט');
  });

  test('a tag that becomes the parent of its new path keeps its own name', async () => {
    const before = rows();
    await rename(2, 'עבודה/פרויקט', 'עבודה/פרויקט/דחוף');
    expect(rows()).toEqual(before);
    expect(notes[0]!.content).toBe('n #עבודה/פרויקט/דחוף');
  });

  test('a tag still used by a note of another account keeps the path of that text', async () => {
    notes[0]!.accountId = 2;
    const before = rows();
    await rename(2, 'עבודה/פרויקט', 'עבודה/משימה');
    expect(rows()).toEqual(before);
    expect(notes[0]!.content).toBe('n #עבודה/פרויקט');
  });

  test('a tag without notes moves to the new path as one segment', async () => {
    links = [];
    await rename(2, 'עבודה/פרויקט', 'עבודה/משימה');
    expect(rows()).toEqual([[1, 'עבודה', 0], [2, 'משימה', 1]]);
    await rename(2, 'עבודה/משימה', 'בית/משימה');
    expect(rows()).toEqual([[1, 'עבודה', 0], [2, 'משימה', 3], [3, 'בית', 0]]);
  });

  test('a tag without notes is not moved below itself or onto an existing path', async () => {
    links = [];
    tags.push({ id: 3, name: 'משימה', parent: 1, accountId: 1 });
    const before = rows();
    await rename(1, 'עבודה', 'עבודה/פרויקט/כללי');
    await rename(2, 'עבודה/פרויקט', 'עבודה/משימה');
    expect(rows()).toEqual(before);
  });
});
