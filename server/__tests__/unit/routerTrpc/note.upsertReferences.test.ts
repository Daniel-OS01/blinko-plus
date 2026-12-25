import { describe, test, expect, mock, beforeEach } from 'bun:test';

/**
 * Linked notes are returned with their text, so saving a note may link only to
 * notes the caller can read. An editor of a shared note does not see links to
 * notes hidden from them, so their save must leave those links in place.
 *
 * The heavy modules are mocked so the real resolver can run without a database.
 */

const READABLE = 10;
const ALSO_READABLE = 11;
const HIDDEN = 20;
const EDITOR = 42;

const visibleTo = (accountId: number) => ({
  OR: [{ accountId }, { internalShares: { some: { accountId } } }],
});

// Applies the access condition like the database would: without it, hidden notes come back too.
const seenThrough = (condition: any, ids: number[]) =>
  Bun.deepEquals(condition, visibleTo(EDITOR)) ? ids.filter((id) => id !== HIDDEN) : ids;

const savedNote = { id: 7, content: 'text', accountId: 1 };
const notesFindMany = mock(({ where: { id, ...access } }: any) =>
  Promise.resolve(seenThrough(access, id.in).map((id) => ({ id }))),
);
const referenceFindMany = mock(({ where }: any) =>
  Promise.resolve(seenThrough(where.toNote, [READABLE, HIDDEN]).map((toNoteId) => ({ toNoteId }))),
);
const referenceCreateMany = mock((_args: any) => Promise.resolve({}));
const referenceDeleteMany = mock((_args: any) => Promise.resolve({}));
const prisma: any = {
  notes: {
    findFirst: () => Promise.resolve(savedNote),
    findUnique: () => Promise.resolve(savedNote),
    findMany: notesFindMany,
    create: () => Promise.resolve(savedNote),
    update: () => Promise.resolve(savedNote),
  },
  noteReference: { findMany: referenceFindMany, createMany: referenceCreateMany, deleteMany: referenceDeleteMany },
  tagsToNote: { findMany: () => Promise.resolve([]) },
  tag: { deleteMany: () => Promise.resolve({}) },
  $queryRaw: () => Promise.resolve([]),
  $executeRaw: () => Promise.resolve(0),
  $transaction: (run: any) => run(prisma),
};
mock.module('../../../prisma', () => ({ prisma }));
mock.module('../../../lib/attachmentBinding', () => ({
  prepareAttachmentBindings: () => Promise.resolve([]),
  bindPreparedAttachments: () => Promise.resolve(),
}));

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

const save = (input: any) =>
  (noteRouter as any).upsert._resolver({
    input: { content: 'text', type: -1, attachments: [], isArchived: null, isTop: null, isShare: null, isRecycle: null, ...input },
    ctx: { id: EDITOR },
  });

describe('note upsert references', () => {
  beforeEach(() => {
    for (const m of [notesFindMany, referenceFindMany, referenceCreateMany, referenceDeleteMany]) m.mockClear();
  });

  test('a new note does not link to a note the caller cannot read', async () => {
    await save({ references: [READABLE, HIDDEN] });
    expect(referenceCreateMany.mock.calls[0][0].data).toEqual([{ fromNoteId: 7, toNoteId: READABLE }]);
  });

  test('an updated note does not link to a note the caller cannot read', async () => {
    await save({ id: 7, references: [READABLE, ALSO_READABLE, HIDDEN] });
    expect(referenceCreateMany.mock.calls.map(([args]) => args.data)).toEqual([[{ fromNoteId: 7, toNoteId: ALSO_READABLE }]]);
  });

  test('a link hidden from the editor survives their save', async () => {
    await save({ id: 7, references: [] });
    expect(referenceDeleteMany.mock.calls.map(([args]) => args.where)).toEqual([
      { fromNoteId: 7, toNoteId: { in: [READABLE] } },
    ]);
  });
});
