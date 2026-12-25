import { describe, test, expect, mock, beforeEach } from 'bun:test';

/**
 * The link and to-do filters of the note list used to replace the access check,
 * because both were stored in `where.OR`. Every filter must narrow the notes the
 * caller may read, never replace that condition.
 *
 * The heavy modules are mocked so the real resolver can run without a database.
 */

const notesFindMany = mock((_args: any) => Promise.resolve([] as any[]));
mock.module('../../../prisma', () => ({ prisma: { notes: { findMany: notesFindMany } } }));

// note.ts pulls in modules that import PrismaClient at module scope.
mock.module('@prisma/client', () => ({ Prisma: {}, PrismaClient: class {} }));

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
  t: { router: (procedures: any) => procedures, middleware: () => () => {} },
  router: (procedures: any) => procedures,
  mergeRouters: (...routers: any[]) => Object.assign({}, ...routers),
  authProcedure: createProcedureBuilder(),
  publicProcedure: createProcedureBuilder(),
  demoAuthMiddleware: () => {},
  superAdminAuthMiddleware: () => {},
}));

// note.ts reaches _app.ts through these, which would be a circular import here.
mock.module('../../../routerTrpc/config', () => ({ getGlobalConfig: () => Promise.resolve({}) }));
mock.module('../../../aiServer', () => ({ AiService: {} }));
mock.module('../../../aiServer/aiModelFactory', () => ({ AiModelFactory: {} }));
mock.module('../../../lib/files', () => ({ FileService: {} }));
mock.module('../../../lib/helper', () => ({ SendWebhook: () => Promise.resolve() }));

const { noteRouter } = await import('../../../routerTrpc/note');

const visibleTo = (accountId: number) => ({
  OR: [{ accountId }, { internalShares: { some: { accountId } } }],
});

const contains = (...texts: string[]) => ({
  OR: texts.map((text) => ({ content: { contains: text, mode: 'insensitive' } })),
});
const links = contains('http://', 'https://');
const todos = contains('- [ ]', '- [x]', '* [ ]', '* [x]');

const listWhere = async (filters: any) => {
  const input = { tagId: null, page: 1, size: 30, orderBy: 'desc', type: -1, isRecycle: false, searchText: '', ...filters };
  await (noteRouter as any).list._resolver({ input, ctx: { id: 42 } });
  return notesFindMany.mock.calls[0][0].where;
};

describe('note list filters', () => {
  beforeEach(() => {
    notesFindMany.mockClear();
  });

  test('the link filter keeps the access check', async () => {
    const where = await listWhere({ withLink: true });
    expect(where.OR).toEqual(visibleTo(42).OR);
    expect(where.AND).toEqual([links]);
  });

  test('the to-do filter keeps the access check', async () => {
    const where = await listWhere({ hasTodo: true });
    expect(where.OR).toEqual(visibleTo(42).OR);
    expect(where.AND).toEqual([todos]);
  });

  test('both filters apply together with a search', async () => {
    const where = await listWhere({ withLink: true, hasTodo: true, searchText: 'garden' });
    // Each search alternative carries its own access condition.
    expect(where.OR).toHaveLength(4);
    for (const option of where.OR) {
      expect(option.accountId === 42 || option.internalShares?.some.accountId === 42).toBe(true);
    }
    expect(where.AND).toEqual([links, todos]);
  });
});
