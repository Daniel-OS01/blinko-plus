import { beforeEach, expect, mock, test } from 'bun:test';
import { createMemoryDb } from '../helpers/memoryDb';

/** The AI calls are stubbed with promises that the test resolves after an edit. */
const { db, rows } = createMemoryDb();
let config: any;
let tagCall: { started: Promise<void>; start: () => void; reply: (text: string) => void; result: Promise<{ text: string }> };
const webhook = mock((..._args: any[]) => {});

mock.module('../../../prisma', () => ({ prisma: db }));
mock.module('../../../routerTrpc/config', () => ({ getGlobalConfig: async () => config }));
mock.module('../../../routerTrpc/notification', () => ({ CreateNotification: async () => {} }));
// The caller the tag job used before it appended to the current content.
mock.module('../../../routerTrpc/_app', () => ({ userCaller: (ctx: any) => ({ notes: noteRouter.createCaller(ctx) }) }));
mock.module('../../../jobs/rebuildEmbeddingJob', () => ({ RebuildEmbeddingJob: {} }));
mock.module('../../../lib/files', () => ({ FileService: {} }));
mock.module('../../../lib/commentWebhook', () => ({ commentWebhookInclude: {}, sendCommentWebhook: () => {} }));
mock.module('../../../lib/helper', () => ({ SendWebhook: webhook, getAllPathTags: async () => [] }));
mock.module('../../../aiServer/aiModelFactory', () => ({
  AiModelFactory: {
    globalConfig: async () => config,
    CommentAgent: async () => ({ generate: async () => ({ text: '' }) }),
    TagAgent: async () => ({ generate: () => { tagCall.start(); return tagCall.result; } }),
  },
}));
const { noteRouter } = await import('../../../routerTrpc/note');
const { AiService } = await import('../../../aiServer');
const { appendToNote } = await import('../../../lib/appendToNote');
const ctx = { id: '1', sub: '1', name: 'alice', role: 'user' } as any;
const caller = noteRouter.createCaller(ctx);
const settle = () => new Promise(resolve => setTimeout(resolve, 20));
const history = () => rows.noteHistory.map(i => [i.version, i.content]);

beforeEach(() => {
  for (const name of Object.keys(rows)) rows[name] = [];
  webhook.mockClear();
  let start!: () => void, reply!: (text: string) => void;
  const started = new Promise<void>(resolve => { start = resolve; });
  const result = new Promise<{ text: string }>(resolve => { reply = text => resolve({ text }); });
  tagCall = { started, start, reply, result };
});

test('a transcription is added to text that was typed while the audio was transcribed', async () => {
  config = { voiceModelId: 5 };
  rows.attachments = [{ id: 1, accountId: 1, noteId: null, name: 'הקלטה.webm', path: '/api/file/r.webm', size: 1, type: 'audio/webm' }];
  let finish!: (value: any) => void;
  AiService.processNoteAudioAttachments = () => new Promise(resolve => { finish = resolve; });

  const note = await caller.upsert({ content: 'טיוטה', attachments: [{ name: 'הקלטה.webm', path: '/api/file/r.webm', size: 1, type: 'audio/webm' }] });
  await caller.upsert({ id: note.id, content: 'טקסט חדש #פגישה' });
  finish({ success: true, transcriptions: [{ fileName: 'הקלטה.webm', transcription: 'שלום מההקלטה' }] });
  await settle();

  expect(rows.notes[0].content).toBe('טקסט חדש #פגישה\nשלום מההקלטה');
  expect(history()).toEqual([[1, 'טיוטה'], [2, 'טקסט חדש #פגישה']]);
  expect(rows.tag.map(tag => tag.name)).toEqual(['פגישה']);
});

test('AI tags are added to text that was typed while the tags were generated', async () => {
  config = { isUseAiPostProcessing: true, aiPostProcessingMode: 'tags', aiTagsPrompt: '' };
  const note = await caller.upsert({ content: 'טיוטה' });
  await tagCall.started;
  await caller.upsert({ id: note.id, content: 'טקסט חדש #פגישה' });
  webhook.mockClear();
  tagCall.reply('#עבודה/דחוף, #רעיון');
  await settle();

  expect(rows.notes[0].content).toBe('טקסט חדש #פגישה\n#עבודה/דחוף #רעיון');
  expect(history()).toEqual([[1, 'טיוטה'], [2, 'טקסט חדש #פגישה']]);
  expect(rows.tag.map(tag => tag.name).sort()).toEqual(['דחוף', 'עבודה', 'פגישה', 'רעיון']);
  expect(webhook).toHaveBeenCalledTimes(1);
});

test('an edit saved between the read and the write is merged by the content guard', async () => {
  rows.notes = [{ id: 10, accountId: 1, content: 'ישן' }];
  const run = db.$transaction;
  let edited = false;
  db.$transaction = async (fn: any) => {
    if (!edited) { edited = true; rows.notes[0].content = 'נערך ברגע האחרון'; }
    return run(fn);
  };
  try {
    await appendToNote({ noteId: 10, text: 'תוספת', editorId: 1 });
  } finally {
    db.$transaction = run;
  }
  expect(rows.notes[0].content).toBe('נערך ברגע האחרון\nתוספת');
  expect(history()).toEqual([[1, 'נערך ברגע האחרון']]);
});

test('nothing is written for an empty result or a deleted note', async () => {
  rows.notes = [{ id: 10, accountId: 1, content: 'תוכן' }];
  expect(await appendToNote({ noteId: 10, text: ' ', editorId: 1 })).toBeNull();
  expect(await appendToNote({ noteId: 11, text: 'תוספת', editorId: 1 })).toBeNull();
  expect(rows.notes[0].content).toBe('תוכן');
  expect(rows.noteHistory).toEqual([]);
});
