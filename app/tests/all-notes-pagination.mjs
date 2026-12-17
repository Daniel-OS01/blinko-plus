// Run with bun app/tests/all-notes-pagination.mjs to isolate browser and API mocks.
import { mock } from 'bun:test';
import assert from 'node:assert/strict';

const queries = [];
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
    return query.page === 1 ? [{ id: 1 }, { id: 2 }] : [{ id: 3 }];
  } } } },
}));

const { BlinkoStore } = await import('../src/store/blinkoStore');
const store = new BlinkoStore();
store.noteList.size.value = 2;
store.noteListFilterConfig.tagId = 42;
store.searchText = 'שלום';
await store.noteList.resetAndCall({});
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
console.log('All Notes pagination, filtering, last page and refresh passed');
