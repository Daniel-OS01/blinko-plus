import { beforeEach, expect, mock, test } from 'bun:test';

// Tokens carry the account id in `sub`. They have no `id`.
const upsert = mock(async (input: any) => input);
const createTask = mock(async (input: any) => ({ id: 1, name: input.name }));
const deleteTask = mock(async () => {});
const listTasks = mock(async () => []);
const findMany = mock(async () => []);
mock.module('@server/lib/helper', () => ({ verifyToken: async () => ({ sub: '7', name: 'dana', role: 'user' }) }));
mock.module('@server/routerTrpc/_app', () => ({ userCaller: () => ({ notes: { upsert } }) }));
mock.module('@server/jobs/aiScheduledTaskJob', () => ({ AIScheduledTaskJob: { createTask, deleteTask, listTasks, getTasks: listTasks } }));
mock.module('@server/prisma', () => ({ prisma: { aiScheduledTask: { findMany, findFirst: async () => null } } }));

const { createScheduledTaskTool, deleteScheduledTaskTool, listScheduledTasksTool } = await import('../../../aiServer/tools/scheduledTask');
const { updateBlinkoTool } = await import('../../../aiServer/tools/updateBlinko');
const run = (tool: any, context: any) => tool.execute({ context: { token: 'jwt', ...context } });

beforeEach(() => [upsert, createTask, deleteTask, listTasks, findMany].forEach((call) => call.mockClear()));

test('scheduled task tools act for the account in the token', async () => {
  await run(createScheduledTaskTool, { name: 'סיכום', prompt: 'p', schedule: '0 9 * * 1' });
  expect(createTask.mock.calls[0][0].accountId).toBe(7);
  await run(deleteScheduledTaskTool, { taskId: 3 });
  expect(deleteTask).toHaveBeenCalledWith(3, 7);
  await run(listScheduledTasksTool, {});
  expect(JSON.stringify([...listTasks.mock.calls, ...findMany.mock.calls])).toContain('7');
});

test('update passes the status flags on, null meaning unchanged', async () => {
  await run(updateBlinkoTool, { id: 5, content: 'טקסט', isArchived: true, isTop: false, isShare: null, isRecycle: null });
  expect(upsert.mock.calls[0][0]).toMatchObject({ id: 5, isArchived: true, isTop: false, isShare: null, isRecycle: null });
});

test('update leaves the note type alone unless one is given', async () => {
  const update = (input: any) => run(updateBlinkoTool, (updateBlinkoTool.inputSchema as any).parse({ id: 5, ...input }));
  await update({ content: 'טקסט' });
  await update({ content: 'text', type: 'todo' });
  await update({ content: 'text', type: 'blinko' });
  expect(upsert.mock.calls.map(([input]) => input.type)).toEqual([-1, 2, 0]);
});
