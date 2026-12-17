// Run with bun app/tests/note-send.mjs. Model a mobile IME whose input callback is still pending.
import { mock } from 'bun:test';
import assert from 'node:assert/strict';

let saved, closed, succeed;
const drafts = { list: [], clear() { this.value = undefined; }, save(value) { if (value) this.value = value; },
  push(item) { this.list.push(item); }, removeByFind(fn) { this.list = this.list.filter(item => !fn(item)); } };
const blinko = {
  createContentStorage: drafts, createAttachmentsStorage: { list: [], clear() {} },
  editContentStorage: drafts, editAttachmentsStorage: { list: [], removeByFind() {} },
  upsertNote: { loading: {}, call: async data => { saved = data; return succeed ? { id: 7 } : undefined; } },
};
const { NoteAutosaves } = await import('../src/store/noteAutosave');
const storage = new Map();
globalThis.localStorage = { getItem: key => storage.get(key), setItem: (key,v) => storage.set(key,v), removeItem: key => storage.delete(key) };
const react = await import('react');
mock.module('react', () => ({ ...react, useEffect() {}, useRef: current => ({ current }) }));
mock.module('react-i18next', () => ({ useTranslation: () => ({ t: key => key }) }));
mock.module('mobx-react-lite', () => ({ observer: component => component }));
mock.module('react-router-dom', () => ({ useNavigate: () => () => {}, useSearchParams: () => [new URLSearchParams()], useLocation: () => ({ pathname: '/' }) }));
mock.module('../src/store', () => ({ RootStore: { Get: () => blinko, Local: fn => fn() } }));
mock.module('../src/store/blinkoStore', () => ({ BlinkoStore: class {} }));
mock.module('../src/components/Common/Editor', () => ({ default: () => null }));
mock.module('../../shared/lib/types', () => ({ NoteType: { NOTE: 1, BLINKO: 0 } }));
const { BlinkoEditor } = await import('../src/components/BlinkoEditor');

for (const mode of ['create', 'edit']) {
  for (succeed of [true, false]) {
    closed = false;
    storage.clear();
    blinko.autosaves = new NoteAutosaves({
      account: () => 'test', write: blinko.upsertNote.call, acknowledged() {}, warn() {},
      findCreation: async () => undefined, read: async () => '',
    });
    blinko.curSelectedNote = { id: 7, content: 'שורה ראשונה' };
    blinko.noteContent = 'שורה ראשונה';
    const editor = BlinkoEditor({ mode, onSended: () => { closed = true; } }).props.children.props;
    const content = 'שורה ראשונה\nשורה אחרונה';
    if (mode === 'edit') blinko.curSelectedNote = { id: 8, content: 'other note' };
    const send = editor.onSend({ content, files: [], references: [], noteType: 0 });
    if (succeed) await send;
    else await assert.rejects(send);
    assert.equal(saved.id, mode === 'edit' ? 7 : undefined);
    if (mode === 'edit') assert.equal(blinko.curSelectedNote.content, 'other note');
    assert.equal(saved.content, content, mode);
    assert.equal(closed, succeed);
    if (!succeed) assert.equal(mode === 'create' ? drafts.value.content : drafts.list[0].content, content);
  }
}
console.log('Create and edit preserve the final line and retain failed drafts');
