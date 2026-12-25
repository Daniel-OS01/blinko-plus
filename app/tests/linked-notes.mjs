// Run with bun app/tests/linked-notes.mjs. Saves that never touched the links must not send any.
import { mock } from 'bun:test';
import assert from 'node:assert/strict';

const storage = new Map();
globalThis.localStorage = {
  getItem: key => storage.get(key) ?? null, setItem: (key, value) => { storage.set(key, value); },
  removeItem: key => { storage.delete(key); },
};
globalThis.window = { location: { search: '' }, localStorage };

const user = { id: '1', isOnline: true, error() {}, success() {} };
const writes = [];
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
mock.module('../src/lib/trpc', () => ({ api: { notes: { upsert: { mutate: async data => {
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
assert.deepEqual((await save(unknown, 'א', [5])).references, [5]);
assert.deepEqual((await save(unknown, 'א', [])).references, []);

const sending = open(undefined);
await sending.onSend({ content: 'ב', files: [], references: [], noteType: 0 });
assert.equal(writes.at(-1).content, 'ב');
assert.equal(writes.at(-1).references, undefined);

// Removing the last loaded link still reaches the server.
assert.deepEqual((await save(open([{ toNoteId: 5 }]), 'ג', [])).references, []);
console.log('Links survive saves that never touched them and can still be removed');
process.exit(0);
