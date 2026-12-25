import { expect, mock, test } from 'bun:test';

const shared = { accountId: 1, isShare: true, isRecycle: false, sharePassword: '', shareExpiryDate: null };
let note: any = shared;
const comment = (id: number) => ({ id, content: 'c', guestIP: '10.0.0.7', guestUA: 'ua', guestName: 'g', noteId: 1, parentId: null, accountId: null, createdAt: new Date(), updatedAt: new Date(), account: null, note: null });
const create = mock(async () => comment(3));
mock.module('../../prisma', () => ({
  prisma: {
    notes: { findFirst: async () => note },
    comments: {
      count: async () => 1,
      create,
      findMany: async ({ where }: any) => (where.parentId === null ? [comment(1)] : where.parentId.in[0] === 1 ? [comment(2)] : []),
    },
    conversation: {
      findUnique: async () => ({ id: 4, isShare: true, messages: [{ id: 1, content: 'answer', metadata: { notes: [{ content: 'PRIVATE' }] } }] }),
    },
  },
}));
mock.module('../../routerTrpc/notification', () => ({ CreateNotification: async () => {} }));
mock.module('../../lib/commentWebhook', () => ({ buildCommentWebhookPayload: () => ({}), commentAccountSelect: {}, commentWebhookInclude: {}, sendCommentWebhook: async () => {} }));
mock.module('../../aiServer', () => ({ AiService: {} }));

const { commentRouter } = await import('../../routerTrpc/comment');
const { conversationRouter } = await import('../../routerTrpc/conversation');
const { cache } = await import('../../../shared/lib/cache');
const comments = commentRouter.createCaller({} as any);

test('comments on a trashed note are closed to visitors', async () => {
  const input = { noteId: 1, content: 'hi', guestName: 'g' };
  expect((await comments.list({ noteId: 1 })).total).toBe(1);
  note = { ...shared, isRecycle: true };
  await expect(comments.list({ noteId: 1 })).rejects.toMatchObject({ code: 'FORBIDDEN' });
  await expect(comments.create(input)).rejects.toThrow();
  expect(create).not.toHaveBeenCalled();
  note = shared;
});

test('readers never get the address of a commenter', async () => {
  const { items } = await comments.list({ noteId: 1 });
  expect(items[0].replies).toHaveLength(1);
  expect(JSON.stringify(items)).not.toContain('10.0.0.7');
});

test('a shared conversation leaves out the notes behind the answers', async () => {
  const shareId = Buffer.from('blinko-ai-share-4').toString('base64');
  const conversation = await conversationRouter.createCaller({} as any).publicDetail({ shareId });
  expect(conversation.messages[0].content).toBe('answer');
  expect(JSON.stringify(conversation)).not.toContain('PRIVATE');
});

test('an expired cache entry is fetched again', async () => {
  let value = 0;
  const read = () => cache.wrap('expiry-test', async () => ++value, { ttl: 5 });
  expect([await read(), await read()]).toEqual([1, 1]);
  await Bun.sleep(20);
  expect(await read()).toBe(2);
});
