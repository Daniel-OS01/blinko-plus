import { afterAll, beforeAll, beforeEach, expect, mock, test } from 'bun:test';
import express from 'express';
import jwt from 'jsonwebtoken';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createExpressMiddleware } from '@trpc/server/adapters/express';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

process.env.JWT_SECRET = randomBytes(32).toString('hex');
const account = { id: 1, role: 'superadmin', name: 'owner' };
let created: any[] = [];
let boundFiles: any[] = [];
const completions = mock(async (_options: any) => ({ result: { fullStream: [] }, notes: [] }));
const postProcess = mock(async (_options: any) => {});
const notes = {
  findFirst: async () => ({ id: 5, accountId: 1, content: 'PRIVATE' }),
  findUnique: async ({ where }: any) => ({ id: where.id, accountId: 1, content: '' }),
  findMany: async () => [],
  create: async ({ data }: any) => { created.push(data); return { ...data, id: 17 }; },
};
const db: any = {
  accounts: { findFirst: async () => account, findUnique: async () => account, findMany: async () => [account], count: async () => 1 },
  config: { findMany: async () => [], findFirst: async () => null },
  attachments: { findMany: async () => boundFiles, updateMany: async () => ({ count: 1 }) },
  notes,
  tagsToNote: { findMany: async () => [] },
  $queryRaw: async () => [],
  $executeRaw: async () => 0,
  $transaction: async (fn: any) => fn(db),
};
const configRow = { isUseAiPostProcessing: true };
mock.module('../../prisma', () => ({ prisma: db }));
mock.module('../../../prisma/seed', () => ({ hashPassword: mock(), verifyPassword: mock() }));
mock.module('../../../prisma/seedData', () => ({ createSeed: mock() }));
mock.module('../../routerExpress/auth/config', () => ({ reinitializeOAuthStrategies: mock() }));
mock.module('../../aiServer', () => ({ AiService: { completions, postProcessNote: postProcess } }));
mock.module('../../lib/files', () => ({ FileService: {} }));
mock.module('../../aiServer/aiModelFactory', () => ({ AiModelFactory: {} }));
mock.module('../../jobs/aiScheduledTaskJob', () => ({ AIScheduledTaskJob: {} }));
mock.module('../../jobs/rebuildEmbeddingJob', () => ({ RebuildEmbeddingJob: {} }));
mock.module('../../routerTrpc/config', () => ({ getGlobalConfig: async () => configRow }));

const { router, publicProcedure, authProcedure } = await import('../../middleware');
const { userRouter } = await import('../../routerTrpc/user');
const { noteRouter } = await import('../../routerTrpc/note');
const { aiRouter } = await import('../../routerTrpc/ai');
const routes = router({
  users: userRouter,
  notes: noteRouter,
  ai: aiRouter,
  probe: router({
    open: publicProcedure.query(({ ctx }) => ctx.id ?? 'anonymous'),
    // Contains a granted scope as a substring.
    'notes.upsertMany': authProcedure.query(() => 'reached'),
  }),
});
mock.module('../../routerTrpc/_app', () => ({ userCaller: routes.createCaller }));
const { createContext } = await import('../../context');
const { default: mcp } = await import('../../routerExpress/mcp');
const { default: removeFile } = await import('../../routerExpress/file/delete');
const { generateApiToken, generateToken, getTokenFromRequest, verifyToken } = await import('../../lib/helper');

let server: ReturnType<express.Express['listen']>;
let base: string;
let low: string;
let full: string;

const call = async (path: string, token?: string, input?: unknown) => {
  const response = await fetch(`${base}/trpc/${path}`, {
    method: input === undefined ? 'GET' : 'POST',
    headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) },
    ...(input !== undefined && { body: JSON.stringify({ json: input }) }),
  });
  await response.text();
  return response.status;
};

const connect = async (token: string) => {
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), {
    requestInit: { headers: { authorization: `Bearer ${token}` } },
  }));
  return client;
};

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use('/trpc', createExpressMiddleware({ router: routes, createContext: ({ req, res }) => createContext(req, res) }));
  app.use('/file/delete', removeFile);
  app.use('/', mcp);
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = `http://127.0.0.1:${(server.address() as any).port}`;
  full = await generateApiToken(account);
  low = (await routes.createCaller({ ...account, id: '1', sub: '1' } as any).users.genLowPermToken()).token;
});
afterAll(() => { server.closeAllConnections(); server.close(); });
beforeEach(() => {
  created = [];
  boundFiles = [];
  completions.mockClear();
  postProcess.mockClear();
});

test('the issued low permission token carries exactly the documented scopes', () => {
  expect((jwt.decode(low) as any).permissions).toEqual(['notes.upsert', 'ai.completions']);
  expect(jwt.decode(full)).not.toHaveProperty('permissions');
});

test('tRPC denies a low permission token everything outside its scopes', async () => {
  expect(await call('users.genTokenByUserId', low, { userIds: [1] })).toBe(403);
  expect(await call('users.genLowPermToken', low, null)).toBe(403);
  expect(await call('users.list', low)).toBe(403);
  expect(await call('notes.trashMany', low, { ids: [5] })).toBe(403);
  expect(await call('notes.list', low, {})).toBe(403);
  expect(await call('probe.open', low)).toBe(403);
  expect(await call('probe.notes.upsertMany', low)).toBe(403);
  expect(await call('probe.open')).toBe(200);
  expect(await call('probe.open', full)).toBe(200);
  expect(await call('probe.notes.upsertMany', full)).toBe(200);
});

test('a low permission token creates notes but cannot touch existing ones', async () => {
  expect(await call('notes.upsert', low, { content: 'hello' })).toBe(200);
  expect(created).toHaveLength(1);
  // Server side follow-up work on the new note is not limited by the token.
  expect(postProcess.mock.calls[0]![0].ctx.permissions).toBeUndefined();
  // Except that an AI agent with tools must not follow text this token wrote.
  expect(postProcess.mock.calls[0]![0].allowTools).toBe(false);

  expect(await call('notes.upsert', low, { id: 5, isRecycle: true })).toBe(403);
  // It cannot upload, so a file it names is one it could only expose by sharing the note.
  const withFile = { content: 'x', isShare: true, attachments: [{ name: 'a.txt', path: '/api/file/a.txt', size: 1, type: '' }] };
  for (const noteId of [5, null]) {
    boundFiles = [{ id: 1, path: '/api/file/a.txt', name: 'a.txt', size: 1, type: '', accountId: 1, noteId }];
    expect(await call('notes.upsert', low, withFile)).toBe(403);
  }
  expect(created).toHaveLength(1);
  expect(await call('notes.upsert', full, withFile)).toBe(200);
});

test('AI chat works for a low permission token without note search or tools', async () => {
  const input = { question: 'q', conversations: [], withTools: true, withRAG: true };
  const chat = async (token: string) => {
    const ctx = await createContext({ headers: { authorization: `Bearer ${token}` }, query: {} } as any, {} as any);
    const parts = [];
    for await (const part of await routes.createCaller(ctx).ai.completions(input)) parts.push(part);
    expect(parts).toEqual([{ notes: [] }] as any);
  };
  await chat(low);
  expect(completions.mock.calls[0]![0]).toMatchObject({ withTools: false, withRAG: false });
  await chat(full);
  expect(completions.mock.calls[1]![0]).toMatchObject({ withTools: true, withRAG: true });
});

test('Express routes treat a restricted token as no token unless they opt in', async () => {
  const request = (token: string) => ({ headers: { authorization: `Bearer ${token}` }, query: {} }) as any;
  expect(await getTokenFromRequest(request(low))).toBeNull();
  expect(await getTokenFromRequest({ headers: {}, query: { token: low } } as any)).toBeNull();
  expect(await getTokenFromRequest(request(full))).toMatchObject({ id: '1' });
  expect(await verifyToken(await generateToken(account))).toMatchObject({ name: 'owner' });
  const response = await fetch(`${base}/file/delete`, {
    method: 'POST',
    headers: { authorization: `Bearer ${low}`, 'content-type': 'application/json' },
    body: JSON.stringify({ attachment_path: '/api/file/a.txt' }),
  });
  expect(response.status).toBe(401);
});

test('a malformed permissions claim grants nothing', async () => {
  for (const permissions of [null, '', 'notes.upsert', []]) {
    const token = jwt.sign({ ...account, sub: '1', permissions }, process.env.JWT_SECRET!);
    expect(await call('notes.upsert', token, { content: 'x' })).toBe(403);
    expect(await verifyToken(token)).toBeNull();
  }
});

test('MCP offers a low permission token note creation only', async () => {
  const lowClient = await connect(low);
  expect((await lowClient.listTools()).tools.map(tool => tool.name)).toEqual(['upsertBlinko']);
  await lowClient.callTool({ name: 'upsertBlinko', arguments: { content: 'from mcp' } });
  expect(created.map(note => note.content)).toEqual(['from mcp']);
  await lowClient.close();

  const fullClient = await connect(full);
  const tools = (await fullClient.listTools()).tools.map(tool => tool.name);
  expect(tools).toHaveLength(10);
  expect(tools).toContain('deleteBlinko');
  // A restricted token cannot continue a session opened with a full one.
  const response = await fetch(`${base}/mcp`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${low}`, 'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      'mcp-session-id': (fullClient.transport as any).sessionId,
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 9, method: 'tools/list' }),
  });
  expect(response.status).toBe(403);
  await fullClient.close();
});
