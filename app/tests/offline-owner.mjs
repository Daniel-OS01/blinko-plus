// Run with bun app/tests/offline-owner.mjs. Notes written offline must stay with the account that wrote them.
import { mock } from 'bun:test';
import assert from 'node:assert/strict';
import { observable } from 'mobx';

const legacy = (id, content) => ({ id, content, type: 0, attachments: [], references: [], isOffline: true, pendingSync: true });
const storage = new Map([['offlineNotes', JSON.stringify([legacy(1, 'ישן')])]]);
globalThis.localStorage = {
  getItem: key => storage.get(key) ?? null, setItem: (key, value) => { storage.set(key, value); },
  removeItem: key => { storage.delete(key); },
};
globalThis.window = { location: { search: '' }, localStorage };

const user = observable({ id: '1', token: 'token', isOnline: false, error() {}, success() {} });
let hold;
const writes = [];
mock.module('react-router-dom', () => ({ useSearchParams: () => [new URLSearchParams()], useLocation: () => ({ pathname: '/' }) }));
mock.module('../src/store/root', () => ({ RootStore: { Get: () => user } }));
mock.module('../src/store/module/Toast/Toast', () => ({ ToastPlugin: class {} }));
mock.module('../src/store/baseStore', () => ({ BaseStore: class {} }));
mock.module('../src/store/user', () => ({ UserStore: class {} }));
mock.module('../src/lib/event', () => ({ eventBus: { on() {}, emit() {} } }));
mock.module('../src/lib/helper', () => ({ helper: {} }));
mock.module('../src/lib/i18n', () => ({ default: { t: key => key } }));
mock.module('../src/lib/blinkoEndpoint', () => ({ getBlinkoEndpoint: () => '', isTauriAndEndpointUndefined: () => false }));
mock.module('../src/lib/trpc', () => ({ api: { notes: {
  list: { mutate: async () => [] },
  upsert: { mutate: async (data, options) => {
    // Batching reads the token later than the owner check.
    assert.equal(options?.context?.skipBatch, true);
    writes.push({ account: user.id, data });
    await hold?.promise;
    return { id: 70 + writes.length };
  } },
} } }));

const { BlinkoStore } = await import('../src/store/blinkoStore');
const store = new BlinkoStore();
const visible = () => store.offlineNotes.map(note => note.content);
const queued = () => JSON.parse(storage.get('offlineNotes')).map(note => [note.owner, note.content]);
const sent = () => writes.map(({ account, data }) => [account, data.content]);
const write = async content => { await store.upsertNote.call({ content, type: 0, showToast: false }); await Bun.sleep(2); };

// A note queued before owners existed goes to the account signed in at startup.
assert.deepEqual(visible(), ['ישן']);
assert.deepEqual(queued(), [['1', 'ישן']]);
await write('פרטי');

// The next account neither lists nor uploads the notes of the first one.
user.id = '';
assert.deepEqual(visible(), []);
user.id = '2';
assert.deepEqual(visible(), []);
await store.noteList.resetAndCall({});
assert.deepEqual(store.noteList.value ?? [], []);
await write('שני');
user.isOnline = true;
await store.syncOfflineNotes();
assert.deepEqual(sent(), [['2', 'שני']]);
assert.deepEqual(queued(), [['1', 'ישן'], ['1', 'פרטי']]);

// Switching accounts during an upload stops the queue. The note already sent leaves it, the rest waits.
user.id = '1';
assert.deepEqual(visible(), ['ישן', 'פרטי']);
hold = Promise.withResolvers();
const sync = store.syncOfflineNotes();
await Bun.sleep(0);
user.id = '2';
hold.resolve();
await sync;
assert.deepEqual(sent().slice(1), [['1', 'ישן']]);
assert.deepEqual(queued(), [['1', 'פרטי']]);

// The first account gets its remaining note back and uploads it.
user.id = '1';
await store.syncOfflineNotes();
assert.deepEqual(sent().slice(2), [['1', 'פרטי']]);
assert.deepEqual(queued(), []);

// A note without an owner found at sign in is claimed once, and only by that account.
user.id = '';
store.offlineNoteStorage.push(legacy(9, 'ללא בעלים'));
assert.deepEqual(visible(), []);
// A pending two factor code already sets the id, but proves nothing yet.
user.token = null;
user.id = '2';
assert.deepEqual(visible(), []);
assert.deepEqual(queued(), [[undefined, 'ללא בעלים']]);
user.token = 'token';
assert.deepEqual(visible(), ['ללא בעלים']);
user.id = '1';
assert.deepEqual(visible(), []);
assert.deepEqual(queued(), [['2', 'ללא בעלים']]);
console.log('Offline notes stay with the account that wrote them');
process.exit(0);
