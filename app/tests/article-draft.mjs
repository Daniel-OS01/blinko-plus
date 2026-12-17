import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { chromium } from 'playwright';

// Exercise the real fullscreen and draft/save components with an isolated store
// and a textarea in place of the Vditor widget.
const bundle = await build({
  stdin: { resolveDir: process.cwd(), loader: 'tsx', contents: `
    import { createRoot } from 'react-dom/client';
    import { createLeaveGuard } from './app/src/components/Common/Editor/leaveGuard';
    import { DialogStore } from './app/src/store/module/Dialog';
    import { FullscreenEditor } from './app/src/components/BlinkoCard/FullscreenEditor';
    window.dialog = new DialogStore();
    window.createLeaveGuard = createLeaveGuard;
    import { NoteAutosaves } from './app/src/store/noteAutosave';
    const article = { id: 10, content: 'Original' };
    window.store = {
      autosaves: new NoteAutosaves({
        account: () => 'test', write: async data => window.saved = data, acknowledged() {}, warn() {},
      }),
      noteDetail: { call: async () => {
        if (window.offline) throw new Error('Offline');
        await new Promise(resolve => { window.releaseDetail = resolve; });
        return { ...article, content: 'Latest version' };
      } },
      editContentStorage: {
        list: [{id: 20, content: 'Other draft'}],
        push(item) { this.list.push(item); }, save() {},
        removeByFind(matches) { this.list = this.list.filter(item => !matches(item)); },
      },
      editAttachmentsStorage: { removeByFind() {} },
      upsertNote: { loading: {}, call: async data => window.saved = data },
    };
    createRoot(document.getElementById('dialog')).render(window.dialog.provider());
    createRoot(document.getElementById('root')).render(
      <FullscreenEditor blinkoItem={article} onClose={() => {}} />
    );
  ` },
  tsconfig: 'app/tsconfig.json', jsx: 'automatic', bundle: true, write: false,
  plugins: [{ name: 'article-fixtures', setup(build) {
    const mocks = {
      '@/store': 'export const RootStore = { Get: () => window.store, Local: init => init() }',
      '@/store/blinkoStore': 'export class BlinkoStore {}',
      '@/store/root': 'export const RootStore = { Get: () => window.dialog }',
      '@/lib/hooks': 'export const useHistoryBack = () => {}, useIsIOS = () => true',
      'motion/react': 'export const MotionGlobalConfig = {}; export const motion = { div: "div" }',
      '@/components/Common/Icons': 'export const CancelIcon = () => null',
      '@/lib/event': 'export const eventBus = { on() {}, off() {} }',
      '@/lib/lodash': 'export const _ = { cloneDeep: value => structuredClone(value) }',
      '@/lib/dayjs': 'export default () => null',
      '@shared/lib/types': 'export const NoteType = {}',
      'react-i18next': 'export const useTranslation = () => ({ t: key => key })',
      'react-router-dom': 'export const useLocation = () => ({}), useNavigate = () => null, useSearchParams = () => []',
      'usehooks-ts': 'export const useMediaQuery = () => true',
      '@heroui/react': 'export const Modal = () => null, ModalBody = Modal, ModalContent = Modal, ModalHeader = Modal, Button = ({onPress, children}) => <button onClick={onPress}>{children}</button>, Tooltip = ({children}) => children',
      '@/components/Common/Iconify/icons': 'export const Icon = ({icon}) => icon',
      '../Common/AttachmentRender': 'export const FilesAttachmentRender = () => null',
      './referencesContent': 'export const ReferencesContent = () => null',
      '@/components/Common/MarkdownRender': 'export const MarkdownRender = ({content}) => <article>{content}</article>',
      '../Common/Editor': `export default ({content, onChange, onSend}) => <>
        <textarea defaultValue={content} onChange={e => onChange(e.target.value)} />
        <button onClick={e => onSend({content: e.currentTarget.previousElementSibling.value, files: []})}>Save</button>
      </>`,
    };
    build.onResolve({filter: /.*/}, ({path}) => Object.hasOwn(mocks, path) ? {path, namespace: 'mock'} : undefined);
    build.onLoad({filter: /.*/, namespace: 'mock'}, ({path}) => ({contents: mocks[path], loader: 'jsx', resolveDir: process.cwd()}));
  } }],
});
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL });
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(3000);
  await page.route('**/*', route => route.fulfill({ contentType: 'text/html', body: '<div id="root"></div><div id="dialog"></div>' }));
  for (const offline of [false, true]) {
    await page.goto('https://blinko.test/');
    await page.evaluate(value => { window.offline = value; }, offline);
    await page.addScriptTag({content: bundle.outputFiles[0].text});
    if (offline) {
      assert.equal(await page.locator('article').textContent(), 'Original');
      assert.equal(await page.locator('textarea').count(), 0);
      continue;
    }
    await page.waitForFunction(() => typeof window.releaseDetail === 'function');
    assert.equal(await page.locator('[aria-busy="true"]').textContent(), 'Original');
    assert.equal(await page.locator('textarea').count(), 0);
    await page.evaluate(() => window.releaseDetail());
    assert.equal(await page.locator('textarea').inputValue(), 'Latest version');
    const selectReference = () => page.evaluate(() => {
      window.store.curSelectedNote = { id: 20, content: 'Reference' };
    });
    await page.locator('textarea').fill('');
    await page.getByText('tabler:eye').click();
    assert.equal(await page.locator('article').textContent(), '');
    await page.getByText('tabler:edit').click();
    assert.equal(await page.locator('textarea').inputValue(), '');
    await page.locator('textarea').fill('Draft');
    await page.getByText('tabler:eye').click();
    assert.equal(await page.locator('article').textContent(), 'Draft');
    await selectReference();
    await page.getByText('tabler:edit').click();
    assert.equal(await page.locator('textarea').inputValue(), 'Draft');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('article').textContent(), 'Draft');
    await page.getByText('tabler:edit').click();
    await selectReference();
    await page.locator('textarea').fill('Final');
    await page.getByText('Save').click();
    assert.deepEqual(await page.evaluate(() => [window.saved.id, window.saved.content, window.store.curSelectedNote.content]),
      [10, 'Final', 'Reference']);
    assert.deepEqual(await page.evaluate(() => window.store.editContentStorage.list), [{id: 20, content: 'Other draft'}]);

    // Use the real iOS backdrop handler and DialogStore, including the guard reset.
    await page.evaluate(() => {
      window.guardCalls = 0;
      const editor = { noteType: 0, references: [], files: [], metadata: {} };
      const beforeClose = window.createLeaveGuard(editor, () => window.saving, () => ++window.guardCalls > 1);
      if (!beforeClose()) throw Error('Clean editor must close without prompting');
      editor.files.push({preview: 'new.png'});
      window.dialog.setData({ isOpen: true, preventClose: true, content: 'Editor', beforeClose });
    });
    const backdrop = page.locator('#dialog .backdrop-blur-sm');
    const state = () => page.evaluate(() => [window.dialog.isOpen, window.guardCalls, window.dialog.content]);
    await backdrop.dispatchEvent('click');
    assert.deepEqual(await state(), [true, 0, 'Editor']);
    await page.evaluate(() => { window.dialog.preventClose = false; window.saving = true; });
    await backdrop.dispatchEvent('click');
    assert.deepEqual(await state(), [true, 0, 'Editor']);
    await page.evaluate(() => { window.saving = false; });
    await backdrop.dispatchEvent('click');
    assert.deepEqual(await state(), [true, 1, 'Editor']);
    await backdrop.dispatchEvent('click');
    assert.deepEqual(await state(), [false, 2, '']);
    assert.equal(await page.evaluate(() => window.dialog.beforeClose === undefined), true);
  }
} finally {
  await browser.close();
}
