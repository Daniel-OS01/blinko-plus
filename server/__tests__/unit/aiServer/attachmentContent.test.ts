import { describe, test, expect, mock, beforeEach, afterAll } from 'bun:test';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import AdmZip from 'adm-zip';

const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'blinko-attachment-'));
const getFile = mock(async (filePath: string) => ({ path: path.join(dir, path.basename(filePath)), isTemporary: false }));
const upsert = mock(async (_args: any) => {});
const note = { metadata: {}, content: 'plain' };
let excludeEmbeddingTagId: number | null = null;

mock.module('../../../prisma', () => ({
  prisma: {
    notes: { findUnique: async () => note, update: async () => ({}) },
    tag: { findUnique: async () => ({ name: 'private' }) },
  },
}));
mock.module('../../../aiServer/aiModelFactory', () => ({
  AiModelFactory: {
    GetProvider: async () => ({ VectorStore: { upsert }, Embeddings: {} }),
    globalConfig: async () => ({ excludeEmbeddingTagId }),
    queryAndDeleteVectorById: async () => ({ success: true }),
  },
}));
mock.module('../../../lib/files', () => ({ FileService: { getFile } }));
mock.module('../../../routerTrpc/notification', () => ({ CreateNotification: async () => {} }));
mock.module('../../../routerTrpc/_app', () => ({ userCaller: () => ({}) }));
mock.module('../../../jobs/rebuildEmbeddingJob', () => ({ RebuildEmbeddingJob: {} }));
mock.module('@server/lib/helper', () => ({ getAllPathTags: async () => [], SendWebhook: async () => {} }));
mock.module('@server/lib/commentWebhook', () => ({ commentWebhookInclude: {}, sendCommentWebhook: async () => {} }));
const ai = await import('ai');
mock.module('ai', () => ({ ...ai, embedMany: async ({ values }: any) => ({ embeddings: values.map(() => [0]) }) }));

const { AiService } = await import('../../../aiServer');

const originalFetch = globalThis.fetch;
const originalEnv = { url: process.env.UNSTRUCTURED_API_URL, key: process.env.UNSTRUCTURED_API_KEY };
const fetchMock = mock(async (_url: any, _init?: any) => Response.json([{ type: 'Text', text: 'remote text', metadata: {} }]));

async function write(name: string, content: string) {
  const file = path.join(dir, name);
  await fs.writeFile(file, content);
  return file;
}
/** Smallest real .docx: a zip holding the content types, the root relation and one paragraph. */
function hebrewDocx() {
  const zip = new AdmZip();
  const add = (name: string, xml: string) => zip.addFile(name, Buffer.from(xml, 'utf8'));
  add('[Content_Types].xml', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  add('_rels/.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  add('word/document.xml', '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>שלום עולם</w:t></w:r></w:p></w:body></w:document>');
  return zip.toBuffer();
}
function restore(name: string, value?: string) {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

beforeEach(() => {
  delete process.env.UNSTRUCTURED_API_URL;
  delete process.env.UNSTRUCTURED_API_KEY;
  fetchMock.mockClear();
  getFile.mockClear();
  upsert.mockClear();
  globalThis.fetch = fetchMock as any;
});
afterAll(async () => {
  globalThis.fetch = originalFetch;
  restore('UNSTRUCTURED_API_URL', originalEnv.url);
  restore('UNSTRUCTURED_API_KEY', originalEnv.key);
  await fs.rm(dir, { recursive: true, force: true });
});

describe('without an Unstructured service', () => {
  test.each(['note.xlsx', 'note.mp3', 'note.HEIC', 'note'])('%s is rejected without a request', async (name) => {
    const file = await write(name, 'private');
    await expect(AiService.loadFileContent(file)).rejects.toThrow('unsupported file type');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test('blank variables count as not configured', async () => {
    process.env.UNSTRUCTURED_API_URL = ' ';
    process.env.UNSTRUCTURED_API_KEY = '';
    await expect(AiService.loadFileContent(await write('blank.xlsx', 'private'))).rejects.toThrow('unsupported file type');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test.each(['a.md', 'a.MD', 'a.markdown', 'a.json', 'a.html', 'a.xml', 'a.yaml', 'a.yml', 'a.log', 'a.TXT'])('%s is read locally', async (name) => {
    expect(await AiService.loadFileContent(await write(name, 'local text'))).toBe('local text');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test('an uppercase .PDF uses the local PDF loader', async () => {
    const file = await write('scan.PDF', 'not a real pdf');
    await expect(AiService.loadFileContent(file)).rejects.toThrow('can not load file');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test('embedding skips an unsupported attachment before fetching the file', async () => {
    const result = await AiService.embeddingInsertAttachments({ id: 1, filePath: '/api/file/note.xlsx' });
    expect(result).toMatchObject({ ok: false, skipped: true });
    expect(getFile).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test('embedding still indexes a markdown attachment', async () => {
    await write('indexed.md', 'local text');
    expect(await AiService.embeddingInsertAttachments({ id: 1, filePath: '/api/file/indexed.md' })).toEqual({ ok: true });
    expect(upsert.mock.calls[0][0].metadata[0].text).toBe('local text');
  });

  test('a .doc file is not handed to the docx reader', async () => {
    const result = await AiService.embeddingInsertAttachments({ id: 1, filePath: '/api/file/old.doc' });
    expect(result).toMatchObject({ ok: false, skipped: true });
    expect(getFile).not.toHaveBeenCalled();
  });

  test('a Hebrew .docx is read locally', async () => {
    const file = path.join(dir, 'letter.docx');
    await fs.writeFile(file, hebrewDocx());
    expect(await AiService.loadFileContent(file)).toContain('שלום עולם');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test('attachments of a note with the excluded tag are not embedded', async () => {
    await write('excluded.md', 'secret');
    excludeEmbeddingTagId = 5;
    note.content = 'diary #private';
    try {
      const result = await AiService.embeddingInsertAttachments({ id: 1, filePath: '/api/file/excluded.md' });
      expect(result).toMatchObject({ ok: false, skipped: true });
      expect(getFile).not.toHaveBeenCalled();
      expect(upsert).not.toHaveBeenCalled();
    } finally {
      excludeEmbeddingTagId = null;
      note.content = 'plain';
    }
  });
});

describe('with an Unstructured service', () => {
  test('the configured URL receives the file', async () => {
    process.env.UNSTRUCTURED_API_URL = 'http://unstructured.internal/general';
    expect(await AiService.loadFileContent(await write('note.xlsx', 'cells'))).toBe('remote text');
    expect(fetchMock.mock.calls.map((call) => call[0])).toEqual(['http://unstructured.internal/general']);
  });

  test('a key alone uses the hosted service, also with a blank URL', async () => {
    process.env.UNSTRUCTURED_API_URL = '';
    process.env.UNSTRUCTURED_API_KEY = 'test-key';
    expect(await AiService.loadFileContent(await write('note.xlsx', 'cells'))).toBe('remote text');
    expect(fetchMock.mock.calls[0][0]).toBe('https://api.unstructured.io/general/v0/general');
    expect(fetchMock.mock.calls[0][1].headers['UNSTRUCTURED-API-KEY']).toBe('test-key');
  });
});
