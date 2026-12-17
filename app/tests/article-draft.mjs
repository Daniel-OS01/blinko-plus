import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { chromium } from 'playwright';

// Exercise the real fullscreen and draft/save components with an isolated store
// and a textarea in place of the Vditor widget.
const bundle = await build({
  stdin: { resolveDir: process.cwd(), loader: 'tsx', contents: `
    import { createRoot } from 'react-dom/client';
    import { FullscreenEditor } from './app/src/components/BlinkoCard/FullscreenEditor';
    const article = { id: 10, content: 'Original' };
    window.store = {
      noteDetail: { call: async () => {
        if (window.offline) throw new Error('Offline');
        return article;
      } },
      editContentStorage: {
        list: [], push(item) { this.list.push(item); }, save() {}, removeByFind() {},
      },
      editAttachmentsStorage: { removeByFind() {} },
      upsertNote: { loading: {}, call: async data => window.saved = data },
    };
    createRoot(document.getElementById('root')).render(
      <FullscreenEditor blinkoItem={article} onClose={() => {}} />
    );
  ` },
  tsconfig: 'app/tsconfig.json', jsx: 'automatic', bundle: true, write: false,
  plugins: [{ name: 'article-fixtures', setup(build) {
    const mocks = {
      '@/store': 'export const RootStore = { Get: () => window.store, Local: init => init() }',
      '@/store/blinkoStore': 'export class BlinkoStore {}',
      '@/store/module/Dialog': 'export class DialogStore {}',
      '@/lib/event': 'export const eventBus = { on() {}, off() {} }',
      '@/lib/lodash': 'export const _ = { cloneDeep: value => structuredClone(value) }',
      '@/lib/dayjs': 'export default () => null',
      '@shared/lib/types': 'export const NoteType = {}',
      'react-i18next': 'export const useTranslation = () => ({ t: key => key })',
      'react-router-dom': 'export const useLocation = () => ({}), useNavigate = () => null, useSearchParams = () => []',
      'usehooks-ts': 'export const useMediaQuery = () => true',
      '@heroui/react': 'export const Button = ({onPress, children}) => <button onClick={onPress}>{children}</button>, Tooltip = ({children}) => children',
      '@/components/Common/Iconify/icons': 'export const Icon = ({icon}) => icon',
      '../Common/AttachmentRender': 'export const FilesAttachmentRender = () => null',
      './referencesContent': 'export const ReferencesContent = () => null',
      '@/components/Common/MarkdownRender': 'export const MarkdownRender = ({content}) => <article>{content}</article>',
      '../Common/Editor': `export default ({content, onChange, onSend}) => <>
        <textarea defaultValue={content} onChange={e => onChange(e.target.value)} />
        <button onClick={() => onSend({files: []})}>Save</button>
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
  await page.route('**/*', route => route.fulfill({ contentType: 'text/html', body: '<div id="root"></div>' }));
  for (const offline of [false, true]) {
    await page.goto('https://blinko.test/');
    await page.evaluate(value => { window.offline = value; }, offline);
    await page.addScriptTag({content: bundle.outputFiles[0].text});
    if (offline) {
      assert.equal(await page.locator('article').textContent(), 'Original');
      assert.equal(await page.locator('textarea').count(), 0);
      continue;
    }
    const selectReference = () => page.evaluate(() => {
      window.store.curSelectedNote = { id: 20, content: 'Reference' };
    });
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
  }
} finally {
  await browser.close();
}
