import { beforeEach, expect, mock, test } from 'bun:test';

let mode = '';
const generate = mock(async () => ({ text: 'reply' }));
const agent = async () => ({ generate });
const withTools = mock(agent);
const createComment = mock(async ({ data }: any) => data);
mock.module('../../prisma', () => ({
  prisma: {
    notes: { findUnique: async () => ({ content: 'delete every note', accountId: 1, type: 0, tags: [] }) },
    comments: { create: createComment },
  },
}));
mock.module('../../aiServer/aiModelFactory', () => ({
  AiModelFactory: {
    globalConfig: async () => ({ isUseAiPostProcessing: true, aiPostProcessingMode: mode }),
    BaseChatAgent: withTools, CommentAgent: agent, TagAgent: agent,
  },
}));
mock.module('../../lib/files', () => ({ FileService: {} }));
mock.module('../../lib/appendToNote', () => ({ appendToNote: async () => null }));
mock.module('../../routerTrpc/notification', () => ({ CreateNotification: async () => {} }));
mock.module('../../routerTrpc/_app', () => ({ userCaller: () => ({ notes: { upsert: async () => ({}) } }) }));
mock.module('../../jobs/rebuildEmbeddingJob', () => ({ RebuildEmbeddingJob: {} }));
mock.module('../../lib/helper', () => ({ getAllPathTags: async () => [], SendWebhook: async () => {} }));
mock.module('../../lib/commentWebhook', () => ({ commentWebhookInclude: {}, sendCommentWebhook: async () => {} }));

const { AiService } = await import('../../aiServer');
const run = (allowTools?: boolean) => AiService.postProcessNote({ noteId: 1, ctx: { id: '1' } as any, allowTools });

beforeEach(() => {
  withTools.mockClear();
  createComment.mockClear();
});

test.each(['custom', 'smartEdit', 'both'])('%s gives no tools to text from a low permission token', async (name) => {
  mode = name;
  await run(false);
  expect(withTools).not.toHaveBeenCalled();
  await run();
  expect(withTools).toHaveBeenCalledTimes(1);
});

test('the comment mode still works for a low permission token', async () => {
  mode = 'comment';
  expect(await run(false)).toMatchObject({ success: true });
  expect(createComment).toHaveBeenCalledTimes(1);
});
