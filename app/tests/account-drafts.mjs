// Run with bun app/tests/account-drafts.mjs. Drafts must stay with the account that typed them.
import { mock } from 'bun:test';
import assert from 'node:assert/strict';
import { observable } from 'mobx';

const storage = new Map();
globalThis.localStorage = new Proxy({
  getItem: key => storage.get(key) ?? null, setItem: (key, value) => { storage.set(key, value); },
  removeItem: key => { storage.delete(key); },
}, { ownKeys: () => [...storage.keys()], getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }) });
globalThis.window = { location: { search: '' }, localStorage };

const user = observable({ id: '1', isOnline: true, error() {}, success() {} });
const handlers = {};
let online = false;
let hold;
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
mock.module('../src/lib/event', () => ({ eventBus: { on: (name, fn) => { handlers[name] = fn; }, emit() {} } }));
mock.module('../src/lib/helper', () => ({ helper: {} }));
mock.module('../src/lib/i18n', () => ({ default: { t: key => key } }));
mock.module('../src/lib/blinkoEndpoint', () => ({ getBlinkoEndpoint: () => '', isTauriAndEndpointUndefined: () => false }));
mock.module('../src/components/Common/Editor', () => ({ default: () => null }));
mock.module('../src/lib/trpc', () => ({ api: { notes: {
  list: { mutate: async () => [] },
  upsert: { mutate: async data => {
    if (!online) throw Error('offline');
    await hold?.promise;
    writes.push({ account: user.id, ...data });
    return { id: 70 + writes.length, updatedAt: new Date() };
  } },
} } }));

const { BlinkoStore } = await import('../src/store/blinkoStore');
const { BlinkoEditor } = await import('../src/components/BlinkoEditor');
blinko = new BlinkoStore();
const mount = () => BlinkoEditor({ mode: 'create' }).props.children.props;
const file = { name: 'סוד.png', path: '/api/file/secret.png', size: 1, type: 'image/png' };
const snapshot = content => ({ content, type: 0, references: [5], attachments: [file] });
const type = (editor, content) => { editor.onChange(content); return editor.autosave.stage(snapshot(content)); };
const signOut = () => { handlers['user:signout'](); user.id = ''; };

const editor = mount();
type(editor, 'טיוטה פרטית');
blinko.createAttachmentsStorage.push(file);
blinko.editContentStorage.push({ id: 3, content: 'עריכה פרטית' });
blinko.editAttachmentsStorage.push({ ...file, id: 3 });
await blinko.autosaves.open().flush();
signOut();
assert.equal(blinko.noteContent, '');
assert.equal(blinko.createContentStorage.value.content, '');
// React unmounts the composer after sign out, which flushes its text once more.
type(editor, 'טיוטה פרטית');
editor.autosave.finish();
assert.equal(storage.has('createModeNote'), false);

function assertClean() {
  const next = mount();
  assert.equal(next.content, '');
  assert.deepEqual(next.originFiles, []);
  assert.equal(next.originReference, undefined);
  assert.equal(blinko.editContentStorage.list.length, 0);
  assert.equal(blinko.editAttachmentsStorage.list.length, 0);
}
user.id = '2';
assertClean();
online = true;
blinko.autosaves.resume();
await Bun.sleep(0);
assert.deepEqual(writes, []);

// The first account gets its draft, files and links back, and saves them as one note.
online = false;
user.id = '1';
const restored = mount();
assert.equal(restored.content, 'טיוטה פרטית');
assert.deepEqual(restored.originFiles.map(f => f.path), [file.path]);
assert.deepEqual(restored.originReference, [5]);

// A switch without a sign out event behaves the same.
user.id = '2';
assertClean();
user.id = '1';

// An acknowledgement never replaces what is on screen.
online = true;
hold = Promise.withResolvers();
const open = mount();
type(open, 'טיוטה');
open.autosave.flush();
hold.resolve();
await Bun.sleep(5);
assert.equal(writes.at(-1).content, 'טיוטה');
assert.equal(storage.has('createModeNote'), false);
assert.equal(blinko.createContentStorage.value.content, 'טיוטה');
assert.equal(blinko.noteContent, 'טיוטה');
assert.ok(writes.every(note => note.account === '1'));
blinko.autosaves.open().finish();
console.log('Drafts, files and links stay with their account and survive acknowledgements');
process.exit(0);
