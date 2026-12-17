// Run with bun app/tests/all-notes-pagination.mjs to isolate browser and API mocks.
import { mock } from 'bun:test';
import assert from 'node:assert/strict';

const queries = [];
const params = new URLSearchParams('path=all&tagId=42&searchText=שלום&withFile=1');
mock.module('react-router-dom', () => ({ useSearchParams: () => [params], useLocation: () => ({ pathname: '/' }) }));
mock.module('react', () => ({ useEffect: effect => effect() }));
let pending;
globalThis.localStorage = { getItem: () => null };
globalThis.window = { location: { search: '?path=all' }, localStorage };
mock.module('../src/store/root', () => ({ RootStore: { Get: () => ({ isOnline: true }) } }));
mock.module('../src/store/module/Toast/Toast', () => ({ ToastPlugin: class {} }));
mock.module('../src/store/baseStore', () => ({ BaseStore: class {} }));
mock.module('../src/store/user', () => ({ UserStore: class {} }));
mock.module('../src/lib/event', () => ({ eventBus: { on() {} } }));
mock.module('../src/lib/helper', () => ({ helper: {} }));
mock.module('../src/lib/i18n', () => ({ default: { t: key => key } }));
mock.module('../src/lib/blinkoEndpoint', () => ({ getBlinkoEndpoint: () => '', isTauriAndEndpointUndefined: () => false }));
mock.module('../src/lib/trpc', () => ({
  api: { notes: { list: { mutate: async query => {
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
console.log('Pagination, URL filters, refresh ownership and retry passed');
