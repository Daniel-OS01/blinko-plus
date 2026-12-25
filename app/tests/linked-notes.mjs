// Run with bun app/tests/linked-notes.mjs. Saves that never touched the links must not send any.
import { mock } from 'bun:test';
import assert from 'node:assert/strict';

const storage = new Map();
globalThis.localStorage = {
  getItem: key => storage.get(key) ?? null, setItem: (key, value) => { storage.set(key, value); },
  removeItem: key => { storage.delete(key); },
};
globalThis.window = { location: { search: '' }, localStorage };

const user = { id: '1', token: 'token', isOnline: true, error() {}, success() {} };
const writes = [];
const linked = [1, 2];
let failLinks = false;
let blinko;
const RootStore = { Get: type => type.name === 'BlinkoStore' ? blinko : user, Local: fn => fn() };
const react = await import('react');
mock.module('react', () => ({ ...react, useEffect() {}, useRef: current => ({ current }) }));
mock.module('react-i18next', () => ({ useTranslation: () => ({ t: key => key }) }));
mock.module('mobx-react-lite', () => ({ observer: component => component }));
mock.module('react-router-dom', () => ({ useNavigate: () => () => {}, useSearchParams: () => [new URLSearchParams()], useLocation: () => ({ pathname: '/' }) }));
mock.module('../src/store/root', () => ({ RootStore }));
mock.module('../src/store', () => ({ RootStore }));
mock.module('../src/store/module/Toast/Toast', () => ({ ToastPlugin: class {} }));
mock.module('../src/store/baseStore', () => ({ BaseStore: class {} }));
mock.module('../src/store/user', () => ({ UserStore: class {} }));
mock.module('../src/lib/event', () => ({ eventBus: { on() {}, emit() {} } }));
mock.module('../src/lib/helper', () => ({ helper: {} }));
mock.module('../src/lib/i18n', () => ({ default: { t: key => key } }));
mock.module('../src/lib/blinkoEndpoint', () => ({ getBlinkoEndpoint: () => '', isTauriAndEndpointUndefined: () => false }));
mock.module('../src/components/Common/Editor', () => ({ default: () => null }));
mock.module('../src/lib/trpc', () => ({ api: { notes: {
  detail: { mutate: async () => {
    if (failLinks) throw Error('offline');
    return { id: 7, content: 'טקסט', references: linked.map(toNoteId => ({ toNoteId })) };
  } },
  upsert: { mutate: async data => {
  writes.push(data);
  return { id: data.id ?? 70, updatedAt: new Date() };
} } } } }));

const { BlinkoStore } = await import('../src/store/blinkoStore');
const { BlinkoEditor } = await import('../src/components/BlinkoEditor');
blinko = new BlinkoStore();

// Ticking a checkbox in a card sends the text alone.
await blinko.upsertNote.call({ id: 7, content: '* [x] משימה', refresh: false });
assert.equal(writes.at(-1).references, undefined);
await blinko.upsertNote.call({ id: 7, content: 'x', references: [], refresh: false });
assert.deepEqual(writes.at(-1).references, []);
user.isOnline = false;
assert.deepEqual((await blinko.upsertNote.call({ content: 'offline' })).references, []);
assert.deepEqual((await blinko.upsertNote.call({ content: 'offline', references: [5] })).references, [{ toNoteId: 5 }]);
user.isOnline = true;

const open = references => {
  blinko.curSelectedNote = { id: 7, content: 'טקסט', references };
  return BlinkoEditor({ mode: 'edit' }).props.children.props;
};
const save = async (editor, content, references) => {
  editor.autosave.stage({ content, type: 0, references, attachments: [] });
  await blinko.autosaves.open(7).flush();
  return writes.at(-1);
};

// A note opened without its links keeps them until the user edits the links.
const unknown = open(undefined);
let sent = await save(unknown, 'א', []);
assert.equal(sent.content, 'א');
assert.equal(sent.references, undefined);
// Links added or removed before the old ones are shown change only themselves.
assert.deepEqual((await save(unknown, 'א', [5])).references, [1, 2, 5]);
assert.equal('linkEdits' in sent, false);
assert.deepEqual((await save(unknown, 'א', [])).references, [1, 2]);

// Loading shows the old links next to one added meanwhile, and from then on they can be removed.
const loading = open(undefined);
let shown = [];
loading.autosave.links(merge => { shown = merge(shown); });
shown = [6];
await Bun.sleep(0);
assert.deepEqual(shown, [1, 2, 6]);
assert.deepEqual((await save(loading, 'א1', shown)).references, [1, 2, 6]);
assert.deepEqual((await save(loading, 'א2', [2, 6])).references, [2, 6]);

// While loading fails nothing with links is sent, and the added link waits, also across a new editor.
failLinks = true;
const failing = open(undefined);
failing.autosave.links(merge => { shown = merge([]); });
const count = writes.length;
await save(failing, 'א3', [8]);
assert.equal(writes.length, count);
const reopened = open(undefined);
assert.deepEqual(reopened.originReference, [8]);
await blinko.upsertNote.call({ id: 9, content: 'other', refresh: false });
blinko.autosaves.open(7).stage({ content: 'א4', type: 0, attachments: [] });
failLinks = false;
await blinko.autosaves.open(7).flush();
assert.equal(writes.at(-1).content, 'א4');
assert.deepEqual(writes.at(-1).references, [1, 2, 8]);

const sending = open(undefined);
await sending.onSend({ content: 'ב', files: [], references: [], noteType: 0 });
assert.equal(writes.at(-1).content, 'ב');
assert.equal(writes.at(-1).references, undefined);

// Removing the last loaded link still reaches the server.
assert.deepEqual((await save(open([{ toNoteId: 5 }]), 'ג', [])).references, []);

// The note keeps the edited links, so opening it again after a preview starts from them.
const first = { toNoteId: 5, toNote: { content: 'כותרת' } };
await save(open([first, { toNoteId: 6 }]), 'ד', [5, 7]);
assert.deepEqual(JSON.parse(JSON.stringify(blinko.curSelectedNote.references)), [first, { toNoteId: 7 }]);
console.log('Links survive saves that never touched them and can still be removed');
process.exit(0);
