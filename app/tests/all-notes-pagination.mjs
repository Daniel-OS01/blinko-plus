// Run with bun app/tests/all-notes-pagination.mjs to isolate browser and API mocks.
import { mock } from 'bun:test';
import assert from 'node:assert/strict';

const queries = [];
const upserts = [];
const firstDraft = Promise.withResolvers();
const params = new URLSearchParams('path=all&tagId=42&searchText=שלום&withFile=1');
mock.module('react-router-dom', () => ({ useSearchParams: () => [params], useLocation: () => ({ pathname: '/' }) }));
mock.module('react', () => ({ useEffect: effect => effect() }));
let pending;
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.window = { location: { search: '?path=all' }, localStorage };
mock.module('../src/store/root', () => ({ RootStore: { Get: () => ({ isOnline: true }) } }));
mock.module('../src/store/module/Toast/Toast', () => ({ ToastPlugin: class {} }));
mock.module('../src/store/baseStore', () => ({ BaseStore: class {} }));
mock.module('../src/store/user', () => ({ UserStore: class {} }));
mock.module('../src/lib/event', () => ({ eventBus: { on() {}, emit() {} } }));
mock.module('../src/lib/helper', () => ({ helper: {} }));
mock.module('../src/lib/i18n', () => ({ default: { t: key => key } }));
mock.module('../src/lib/blinkoEndpoint', () => ({ getBlinkoEndpoint: () => '', isTauriAndEndpointUndefined: () => false }));
mock.module('../src/lib/trpc', () => ({
  api: { notes: { upsert: { mutate: async note => {
    upserts.push(note.content);
    if (upserts.length === 1) await firstDraft.promise;
    return { id: upserts.length };
  } }, list: { mutate: async query => {
    queries.push(query);
    if (pending) return pending.promise;
    return query.page === 1 ? [{ id: 1 }, { id: 2 }] : [{ id: 3 }];
  } } } },
}));

const { BlinkoStore } = await import('../src/store/blinkoStore');
const store = new BlinkoStore();
store.noteList.size.value = 2;
store.useQuery();
await Bun.sleep(0);
assert.equal(queries[0].withFile, true);
assert.equal(queries[0].tagId, 42);
assert.equal(queries[0].searchText, 'שלום');
await Promise.all([store.onBottom(), store.onBottom()]);
assert.deepEqual(store.noteList.value.map(note => note.id), [1, 2, 3]);
await store.onBottom();
assert.equal(store.noteList.page, 2);
await store.noteList.resetAndCall({});
assert.deepEqual(queries.map(q => [q.page, q.tagId, q.searchText]), [
  [1, 42, 'שלום'],
  [2, 42, 'שלום'],
  [1, 42, 'שלום'],
]);

const ids = () => store.noteList.value.map(note => note.id);
const oldPage = pending = Promise.withResolvers();
const stale = store.onBottom();
const fresh = pending = Promise.withResolvers();
const refresh = store.noteList.resetAndCall({});
oldPage.resolve([{ id: 3 }]);
await stale;
assert.equal(store.noteList.isLoading, true);
assert.deepEqual(ids(), [1, 2]);
fresh.resolve([{ id: 5 }, { id: 6 }]);
await refresh;
assert.deepEqual(ids(), [5, 6]);

store.noteList.autoAlert = false;
pending = Promise.withResolvers();
const failed = store.onBottom();
pending.reject(new Error('offline'));
await assert.rejects(failed, /offline/);
assert.equal(store.noteList.page, 1);
pending = undefined;
await store.onBottom();
assert.deepEqual(queries.slice(-3).map(q => q.page), [1, 2, 2]);
assert.deepEqual(ids(), [5, 6, 3]);

params.set('searchText', 'updated');
params.set('path', 'archived');
store.useQuery();
await Bun.sleep(0);
assert.equal(queries.at(-1).isArchived, true);
assert.equal(queries.at(-1).searchText, 'updated');
for (const id of [11, 12]) {
  store.offlineNoteStorage.push({ id, content: String(id), pendingSync: true, references: [] });
}
// A refresh during a manual save must leave both drafts and the save lock intact.
store.upsertNote.loading.setValue(true);
await store.syncOfflineNotes();
assert.equal(store.upsertNote.loading.value, true);
assert.deepEqual(upserts, []);
assert.equal(store.offlineNotes.length, 2);
store.upsertNote.loading.setValue(false);

const firstRefresh = store.noteList.resetAndCall({});
await Bun.sleep(0);
const secondRefresh = store.noteList.resetAndCall({});
await Bun.sleep(0);
assert.deepEqual(upserts, ['11']);
assert.equal(store.offlineNotes.length, 2);
firstDraft.resolve();
await Promise.all([firstRefresh, secondRefresh]);
assert.deepEqual(upserts, ['11', '12']);
assert.equal(store.offlineNotes.length, 0);

await store.noteList.resetAndCall({});
pending = Promise.withResolvers();
pending.resolve([{ id: 2 }]);
await store.noteList.callNextPage({});
assert.deepEqual(ids(), [1, 2]);
assert.equal(store.noteList.isLoadAll, true);

// A blocked sync leaves a draft visible but must not change the server page count.
pending = undefined;
store.offlineNoteStorage.push({ id: 13, content: 'draft', pendingSync: true, references: [] });
store.upsertNote.loading.setValue(true);
for (let attempt = 0; attempt < 2; attempt++) {
  await store.noteList.resetAndCall({});
  assert.deepEqual(ids(), [13, 1, 2]);
  assert.equal(store.noteList.isLoadAll, false);
  await store.noteList.callNextPage({});
  assert.deepEqual(ids(), [13, 1, 2, 3]);
  assert.equal(store.noteList.isLoadAll, true);
}
pending = Promise.withResolvers();
pending.resolve([]);
await store.noteList.resetAndCall({});
assert.deepEqual(ids(), [13]);
assert.equal(store.noteList.isLoadAll, true);
store.upsertNote.loading.setValue(false);
console.log('Pagination, URL filters, refresh ownership, retry, offline sync and deduplication passed');
