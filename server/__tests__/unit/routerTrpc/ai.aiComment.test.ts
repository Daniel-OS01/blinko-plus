import { describe, test, expect, mock, beforeEach } from 'bun:test';

/**
 * An AI comment sends the note text to the model, so the caller must be able to
 * read the note: they own it, or it was shared with them internally.
 *
 * The heavy modules are mocked so the real resolver can run without a database.
 */

const notesFindFirst = mock((_args: any) => Promise.resolve(null as any));
const aiComment = mock((_args: any) => Promise.resolve({ id: 5 }));
mock.module('../../../prisma', () => ({ prisma: { notes: { findFirst: notesFindFirst } } }));
mock.module('@prisma/client', () => ({ Prisma: {}, PrismaClient: class {} }));
mock.module('../../../aiServer', () => ({ AiService: { AIComment: aiComment } }));
mock.module('../../../aiServer/aiModelFactory', () => ({ AiModelFactory: {} }));
mock.module('../../../jobs/rebuildEmbeddingJob', () => ({ RebuildEmbeddingJob: {} }));
mock.module('../../../lib/helper', () => ({ getAllPathTags: () => Promise.resolve([]) }));
mock.module('../../../lib/proxy', () => ({ fetchWithProxy: () => {} }));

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

const { aiRouter } = await import('../../../routerTrpc/ai');
const input = { content: 'Summarise', noteId: 7 };
const comment = () => (aiRouter as any).AIComment._resolver({ input, ctx: { id: '42' } });

describe('ai AIComment', () => {
  beforeEach(() => {
    notesFindFirst.mockClear();
    aiComment.mockClear();
  });

  test('refuses a note the caller cannot read, before the AI service runs', async () => {
    await expect(comment()).rejects.toThrow('Note not found or you do not have access');
    expect(aiComment).not.toHaveBeenCalled();
  });

  test('comments on a note the caller owns or was given', async () => {
    notesFindFirst.mockImplementationOnce(() => Promise.resolve({ id: 7 }));
    expect(await comment()).toEqual({ id: 5 });
    expect(notesFindFirst.mock.calls[0][0].where).toEqual({
      id: 7,
      OR: [{ accountId: 42 }, { internalShares: { some: { accountId: 42 } } }],
    });
    expect(aiComment).toHaveBeenCalledWith(input);
  });
});
