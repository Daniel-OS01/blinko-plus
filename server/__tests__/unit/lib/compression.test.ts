import { afterAll, beforeAll, expect, test } from 'bun:test';
import express from 'express';
import http from 'http';
import zlib from 'zlib';
import fs from 'fs';
import { randomBytes } from 'crypto';
import { EventEmitter } from 'events';
import path from 'path';
import { compression } from '../../../lib/compression';

const body = 'a'.repeat(5000);
let release: () => void;
let sentAfterWrite = false;
let server: http.Server;
const dir = fs.mkdtempSync(path.join(import.meta.dir, 'tmp-'));

beforeAll(async () => {
  fs.writeFileSync(path.join(dir, 'app.js'), body);
  const app = express();
  app.use(compression);
  app.use(express.static(dir));
  app.get('/stream', async (_req, res) => {
    res.setHeader('Content-Type', 'application/json');
    res.write('first');
    await new Promise<void>((resolve) => (release = resolve));
    res.end('second');
  });
  app.get('/sse', (_req, res) => { res.setHeader('Content-Type', 'text/event-stream'); res.end(body); });
  app.get('/api/file/a.txt', (_req, res) => { res.type('text').send(body); });
  app.get('/no-transform', (_req, res) => { res.set('Cache-Control', 'public, no-transform'); res.type('text').send(body); });
  app.get('/late-error', (_req, res) => { res.type('text'); res.write(body); sentAfterWrite = res.headersSent; res.end(); });
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
});
afterAll(() => { server.close(); fs.rmSync(dir, { recursive: true }); });

const get = (url: string, headers: Record<string, string> = {}, method = 'GET') =>
  new Promise<http.IncomingMessage>((resolve, reject) => {
    http.request({ port: (server.address() as any).port, path: url, method, headers: { 'accept-encoding': 'gzip', ...headers } }, resolve).on('error', reject).end();
  });
const read = async (res: http.IncomingMessage) => Buffer.concat(await res.toArray());

test('static text is gzipped, revalidates with 304 and varies', async () => {
  const res = await get('/app.js');
  expect(res.headers['content-encoding']).toBe('gzip');
  expect(res.headers.vary).toContain('Accept-Encoding');
  expect(zlib.gunzipSync(await read(res)).toString()).toBe(body);
  const cached = await get('/app.js', { 'if-none-match': res.headers.etag! });
  expect(cached.statusCode).toBe(304);
  expect(cached.headers.vary).toContain('Accept-Encoding');
  const head = await get('/app.js', {}, 'HEAD');
  expect(head.statusCode).toBe(200);
  expect((await read(head)).length).toBe(0);
});

test('range, event stream and file route replies stay as they are', async () => {
  const range = await get('/app.js', { range: 'bytes=0-9' });
  expect(range.statusCode).toBe(206);
  expect(range.headers['content-encoding']).toBeUndefined();
  expect((await read(range)).length).toBe(10);
  for (const url of ['/sse', '/api/file/a.txt', '/no-transform']) {
    const res = await get(url);
    expect(res.headers['content-encoding']).toBeUndefined();
    expect((await read(res)).toString()).toBe(body);
  }
});

test('a streamed reply arrives before it has ended', async () => {
  const res = await get('/stream');
  expect(res.headers['content-encoding']).toBe('gzip');
  const gunzip = res.pipe(zlib.createGunzip());
  const chunks: string[] = [];
  const done = new Promise((resolve) => gunzip.on('end', resolve));
  await new Promise<void>((resolve) => gunzip.on('data', (c) => { chunks.push(String(c)); resolve(); }));
  expect(chunks).toEqual(['first']);
  release();
  await done;
  expect(chunks.join('')).toBe('firstsecond');
});

test('after the first write an error handler can see that the reply has started', async () => {
  expect(zlib.gunzipSync(await read(await get('/late-error'))).toString()).toBe(body);
  expect(sentAfterWrite).toBe(true);
});

test('a writer waiting for the client is released when the client leaves', async () => {
  // A client that never reads: the socket takes nothing more after the first chunk.
  const headers = new Map<string, unknown>([['Content-Type', 'text/plain']]);
  const res: any = Object.assign(new EventEmitter(), {
    statusCode: 200, headersSent: false, write: () => false, end: () => res, destroy: () => {}, flushHeaders: () => {}, vary: () => {},
    getHeader: (name: string) => headers.get(name), setHeader: (name: string, value: unknown) => headers.set(name, value),
    removeHeader: (name: string) => headers.delete(name),
  });
  compression({ path: '/x', method: 'GET', acceptsEncodings: () => ['gzip'] } as any, res, () => {});
  let released = true;
  for (let i = 0; i < 50 && released; i++) {
    released = false;
    res.once('drain', () => (released = true));
    if (res.write(randomBytes(65536))) released = true;
    else await Bun.sleep(20);
  }
  expect(released).toBe(false);
  res.emit('close');
  expect(released).toBe(true);
});
