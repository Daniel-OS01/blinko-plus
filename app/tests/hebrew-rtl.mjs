import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const catalog = async lang => JSON.parse(await readFile('app/public/locales/' + lang + '/translation.json', 'utf8'));
const en = await catalog('en');
const he = await catalog('he');
assert.deepEqual(Object.keys(he).sort(), Object.keys(en).sort());
const tokens = text => (text.match(/\$?\{+[^}]+\}+|<[^>]+>/g) || []).sort();
for (const [key, value] of Object.entries(en)) {
  assert.equal(Boolean(he[key]), Boolean(value), key);
  assert.deepEqual(tokens(he[key]), tokens(value), key);
}

const bundle = await build({
  stdin: {
    contents: `
      export { default as i18n } from './app/src/lib/i18n';
      export { serverMessage } from './app/src/lib/serverMessage';
      export { default as dayjs } from './app/src/lib/dayjs';
      export { applyDirection, layoutDirection } from './app/src/lib/textDirection';
      import { useTextDirection } from './app/src/lib/textDirection';
      import { TableWrapper } from './app/src/components/Common/MarkdownRender/TableWrapper';
      import { createElement } from 'react';
      import { createRoot } from 'react-dom/client';
      import { CardBlogBox } from './app/src/components/BlinkoCard/cardBlogBox';
      const card = createRoot(document.getElementById('card'));
      export function renderCard(title, content, direction) {
        window.preference = direction;
        card.render(createElement(CardBlogBox, { blinkoItem: { title, content } }));
      }
      function Note({ direction }) {
        return createElement('div', { ref: useTextDirection(direction), className: 'markdown-body' });
      }
      const table = createRoot(document.getElementById('table'));
      export const renderTable = () => table.render(createElement(TableWrapper));
      function EditorHost() {
        return createElement('div', { ref: useTextDirection('auto'), id: 'editor' });
      }
      const editorHost = createRoot(document.getElementById('editor-host'));
      editorHost.render(createElement(EditorHost));
      const root = createRoot(document.getElementById('note'));
      export const renderNote = direction => root.render(createElement(Note, { direction }));
    `,
    resolveDir: process.cwd(),
  },
  tsconfig: 'app/tsconfig.json', jsx: 'automatic',
  plugins: [{ name: 'isolate-card', setup(build) {
    const mocks = {
      '@/store/root': 'export const RootStore = { Get: () => ({ textDirection: { value: window.preference } }) }',
      '@/store/baseStore': 'export class BaseStore {}',
      '@/store/blinkoStore': 'export class BlinkoStore {}',
      '@/lib/helper': 'export const helper = {}',
      'react-router-dom': 'export const useNavigate = () => () => {}',
    };
    build.onResolve({ filter: /.*/ }, ({ path }) => Object.hasOwn(mocks, path) ? { path, namespace: 'mock' } : undefined);
    build.onLoad({ filter: /.*/, namespace: 'mock' }, ({ path }) => ({ contents: mocks[path] }));
  } }],
  bundle: true, write: false, globalName: 'testApp',
});
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL });
try {
  const page = await browser.newPage();
  await page.route('**/*', route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/') return route.fulfill({ contentType: 'text/html', body: '<html dir="rtl"><div id="editor-host"></div><div id="note"></div><div id="table"></div><div id="card"></div>' });
    if (path.startsWith('/locales/he-IL/')) return route.fulfill({ status: 404 });
    if (path.startsWith('/locales/')) return route.fulfill({ path: 'app/public' + path });
    if (path.startsWith('/dist/')) return route.fulfill({ path: 'node_modules/vditor' + path });
    return route.abort();
  });
  await page.goto('https://blinko.test/?lng=he-IL');
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  await page.waitForFunction(() => testApp.i18n.isInitialized);
  const locale = () => page.evaluate(() => [document.documentElement.lang, document.documentElement.dir,
    testApp.dayjs.locale(), testApp.i18n.t('notes')]);
  assert.deepEqual(await locale(), ['he', 'rtl', 'he', 'פתקים']);
  await page.evaluate(() => testApp.renderTable());
  const checkEmptyTable = async catalog => {
    const table = page.getByLabel(catalog['empty-table'], { exact: true }).first();
    await table.waitFor({ timeout: 5000 });
    assert.ok((await table.innerText()).includes(catalog['no-data']));
  };
  await checkEmptyTable(he);
  const messages = ['Incorrect password', 'Note not found', 'Failed to move files: EACCES', 'Unknown provider detail'];
  const displayedErrors = () => page.evaluate(values => values.map(testApp.serverMessage), messages);
  assert.deepEqual(await displayedErrors(), [he['password-error'], he['note-not-found'],
    he['file-move-error'] + ': EACCES', messages[3]]);
  assert.deepEqual(await page.evaluate(() => [
    testApp.i18n.t('add-named-model', { model: 'GPT', provider: 'OpenAI' }),
    testApp.i18n.t('hours-left', { count: 1 }),
    testApp.i18n.t('hours-left', { count: 2 }),
    testApp.i18n.t('hours-left', { count: 3 }),
  ]), ['הוספת GPT ל־OpenAI', 'נותרה שעה אחת', 'נותרו שעתיים', 'נותרו 3 שעות']);
  await page.addStyleTag({ path: 'node_modules/vditor/dist/index.css' });
  await page.addStyleTag({ path: 'app/src/styles/vditor.css' });
  await page.addStyleTag({ path: 'app/src/styles/github-markdown.css' });
  await page.addStyleTag({ path: 'app/src/styles/direction.css' });
  for (const [title, preview, preference, titleDir, previewDir = titleDir] of [
    ['API מדריך למתחילים', 'Project notes\nכמה שורות בעברית על העבודה בגינה', 'auto', 'rtl'],
    ['English', 'Mostly English with שלום', 'auto', 'ltr'],
    ['כותרת', 'English preview', 'auto', 'rtl', 'ltr'],
    ['Title', 'תקציר בעברית', 'auto', 'ltr', 'rtl'],
    ['כותרת', 'תוכן', 'ltr', 'ltr'],
    ['English', 'Some text', 'rtl', 'rtl'],
  ]) {
    await page.evaluate(args => testApp.renderCard(...args), [title, preview, preference]);
    await page.waitForFunction(([title, titleDir, previewDir]) => {
      const fields = document.querySelectorAll('.blog-content > div');
      return fields.length === 2 && fields[0].textContent === title &&
        getComputedStyle(fields[0]).direction === titleDir && getComputedStyle(fields[1]).direction === previewDir;
    }, [title, titleDir, previewDir], { timeout: 3000 });
  }
  await page.evaluate(() => testApp.renderNote('auto'));
  const note = page.locator('.markdown-body');
  await note.evaluate(el => {
    el.innerHTML = '<p>שלום</p><p>English</p><ul><li>משימה</li></ul><pre><code>foo()</code></pre>';
  });
  const directions = () => note.locator('p,li,code').evaluateAll(nodes => nodes.map(el => getComputedStyle(el).direction));
  assert.deepEqual(await directions(), ['rtl', 'ltr', 'rtl', 'ltr']);
  await page.evaluate(() => testApp.renderNote('rtl'));
  await page.waitForSelector('.markdown-body p[dir=rtl]');
  assert.deepEqual(await directions(), ['rtl', 'rtl', 'rtl', 'ltr']);
  await page.evaluate(() => testApp.renderNote('auto'));
  await page.waitForSelector('.markdown-body p[dir=auto]');
  await note.locator('p').first().evaluate(el => { el.textContent = 'English'; });
  assert.deepEqual(await directions(), ['ltr', 'ltr', 'rtl', 'ltr']);
  await page.evaluate(() => { document.documentElement.dir = 'ltr'; });
  await page.addStyleTag({ content: 'li::marker { color: rgb(255, 0, 0) }' });
  // Measure painted markers. A correctly aligned paragraph alone can hide a
  // bullet stranded at the opposite edge or clipped by an overflow container.
  async function checkMarkers(container, thirdIsRtl = false) {
    const png = (await page.screenshot()).toString('base64');
    const checks = await container.evaluate(async (root, png) => {
      const image = new Image();
      image.src = 'data:image/png;base64,' + png;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(image, 0, 0);
      return [...root.querySelectorAll('li')].map(item => {
        const rtl = getComputedStyle(item).direction === 'rtl';
        const box = item.getBoundingClientRect();
        const task = item.querySelector(':scope > input');
        if (task) {
          const rect = task.getBoundingClientRect();
          return [rtl, rtl ? rect.left >= box.right : rect.right <= box.left];
        }
        const height = parseFloat(getComputedStyle(item).lineHeight) || 20;
        const pixels = ctx.getImageData(rtl ? box.right : box.left - 32, box.top, 32, height).data;
        return [rtl, pixels.some((r, i) => i % 4 === 0 && r > 180 && pixels[i + 1] < 140 && pixels[i + 2] < 140)];
      });
    }, png);
    assert.deepEqual(checks, [[true, true], [true, true], [thirdIsRtl, true], [true, true]]);
  }
  await note.evaluate(el => {
    el.style.overflow = 'hidden';
    el.innerHTML = '<ul><li><p>API בדיקת כיוון בעברית</p><ol><li>מספר</li></ol></li>' +
      '<li><p>English</p></li><li class="task-list-item"><input type="checkbox">משימה</li></ul>';
  });
  await checkMarkers(note);
  await note.locator('p').first().evaluate(p => { p.firstChild.data = 'English'; });
  assert.equal(await note.locator('li').first().getAttribute('dir'), 'ltr');
  await note.evaluate(el => {
    el.innerHTML = '<p>English</p><p>English</p><ul><li>משימה</li></ul><pre><code>foo()</code></pre>';
    document.documentElement.dir = 'rtl';
  });
  await page.addScriptTag({ path: 'node_modules/vditor/dist/index.min.js' });
  // Android keyboards can leave the final word in composition until focus changes.
  await page.evaluate(async () => {
    window.imeEditor = await new Promise(resolve => {
      const editor = new Vditor('editor', {
        mode: 'ir', cdn: location.origin, lang: 'en_US', cache: { enable: false },
        input: value => { window.lastInput = value; },
        after: () => resolve(editor),
      });
    });
    imeEditor.setValue('ראשונה');
    const root = document.querySelector('.vditor-ir [contenteditable=true]');
    root.focus();
    getSelection().collapse(root.querySelector('p').firstChild, 'ראשונה'.length);
  });
  await page.keyboard.press('Enter');
  const ime = await page.context().newCDPSession(page);
  await ime.send('Input.imeSetComposition', { text: 'אחרונה', selectionStart: 6, selectionEnd: 6 });
  const snapshot = await page.evaluate(() => [imeEditor.getValue(), window.lastInput || '']);
  assert.match(snapshot[0], /ראשונה\s+אחרונה/);
  assert.ok(!snapshot[1].includes('אחרונה'));
  await ime.send('Input.insertText', { text: 'אחרונה' });
  await ime.detach();
  await page.evaluate(() => imeEditor.destroy());
  for (const mode of ['ir', 'wysiwyg', 'sv']) {
    const result = await page.evaluate(async mode => {
      const editor = await new Promise(resolve => {
        const instance = new Vditor('editor', {
          mode, cdn: location.origin, lang: 'en_US', cache: { enable: false },
          value: 'שלום Blinko\n\nEnglish שלום\n\n- [ ] משימה\n\n```js\nconst x = 1;\n```',
          after: () => resolve(instance),
        });
      });
      const original = editor.getValue();
      const root = document.querySelector('.vditor-' + mode);
      const dirs = [];
      for (const direction of ['auto', 'rtl', 'ltr']) {
        document.querySelector('#editor').dataset.textDirection = direction;
        testApp.applyDirection(root, direction);
        if (editor.getValue() !== original) throw Error('Markdown changed in ' + mode);
        if (mode === 'sv') {
          const rect = root.getBoundingClientRect();
          const lines = [...root.querySelectorAll('[data-type="text"]')].filter(el => el.textContent.includes('שלום'));
          dirs.push(lines.map(el => el.getBoundingClientRect().left > rect.left + rect.width / 2 ? 'rtl' : 'ltr'));
        } else {
          const paragraphs = [...root.querySelectorAll('p')].filter(el => el.textContent.includes('שלום'));
          dirs.push(paragraphs.map(el => getComputedStyle(el).direction));
          if (getComputedStyle(root.querySelector('code')).direction !== 'ltr') throw Error('Code should remain LTR');
          if (!root.querySelector('li input[type=checkbox]')) throw Error('Task checkbox missing');
        }
      }
      if (mode === 'sv') {
        const container = document.getElementById('editor');
        container.classList.add('fullscreen-editor');
        container.style.height = '300px';
        editor.setValue('שלום Blinko\n\n'.repeat(100));
        for (const preview of ['block', 'none']) {
          container.querySelector('.vditor-preview').style.display = preview;
          if (getComputedStyle(root).overflowY !== 'auto' || root.scrollHeight <= root.clientHeight) {
            throw Error('Fullscreen source must scroll with preview ' + preview);
          }
          root.scrollTop = 50;
          if (!root.scrollTop) throw Error('Source did not scroll');
        }
      }
      window.editorInstance = editor;
      return dirs;
    }, mode);
    if (mode !== 'sv') {
      await page.evaluate(mode => {
        document.documentElement.dir = 'ltr';
        window.editorInstance.setValue('- API בדיקת כיוון בעברית\n  1. מספר\n- English\n- [ ] משימה');
        document.getElementById('editor').dataset.textDirection = 'auto';
      }, mode);
      const editor = page.locator('.vditor-' + mode);
      await checkMarkers(editor);
      const english = editor.locator('li').nth(2);
      await english.click();
      await page.keyboard.press('End');
      await page.keyboard.insertText(' עכשיו כותבים בעברית');
      await page.waitForFunction(mode => {
        const item = document.querySelectorAll('.vditor-' + mode + ' li')[2];
        return item?.textContent.includes('עכשיו') && getComputedStyle(item).direction === 'rtl';
      }, mode, { timeout: 3000 });
      await checkMarkers(editor, true);
      await page.evaluate(() => { document.documentElement.dir = 'rtl'; });
    }
    await page.evaluate(() => window.editorInstance.destroy());
    assert.deepEqual(result, [['rtl', 'ltr'], ['rtl', 'rtl'], ['ltr', 'ltr']], mode);
  }
  await page.evaluate(async () => { await testApp.i18n.changeLanguage('en'); });
  await checkEmptyTable(en);
  assert.deepEqual(await displayedErrors(), messages);
  assert.deepEqual(await locale(), ['en', 'rtl', 'en', 'Notes']);
  assert.deepEqual(await page.evaluate(() => ['rtl', 'auto', 'ltr'].map(value =>
    testApp.layoutDirection(value, testApp.i18n.dir('en')))), ['rtl', 'ltr', 'ltr']);
  await note.locator('p').first().evaluate(el => { el.textContent = 'שלום'; });
  assert.deepEqual(await directions(), ['rtl', 'ltr', 'rtl', 'ltr']);
  // The closed registration error never shows its raw text. Languages without the string fall back to English.
  for (const [lang, expected] of [['he', he], ['en', en], ['de', en]]) {
    await page.evaluate(lang => testApp.i18n.changeLanguage(lang), lang);
    assert.equal(await page.evaluate(() => testApp.serverMessage('not allow register')), expected['registration-disabled'], lang);
  }
  console.log('Hebrew catalog, locale switching and Vditor direction checks passed');
} finally {
  await browser.close();
}
