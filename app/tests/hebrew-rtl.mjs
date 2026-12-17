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
      function Note({ direction }) {
        return createElement('div', { ref: useTextDirection(direction), className: 'markdown-body' });
      }
      const table = createRoot(document.getElementById('table'));
      export const renderTable = () => table.render(createElement(TableWrapper));
      const root = createRoot(document.getElementById('note'));
      export const renderNote = direction => root.render(createElement(Note, { direction }));
    `,
    resolveDir: process.cwd(),
  },
  bundle: true, write: false, globalName: 'testApp',
});
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge' });
try {
  const page = await browser.newPage();
  await page.route('**/*', route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/') return route.fulfill({ contentType: 'text/html', body: '<html dir="rtl"><div id="editor"></div><div id="note"></div><div id="table"></div>' });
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
          after: () => resolve(instance),
        });
      });
      editor.setValue('שלום Blinko\n\nEnglish שלום\n\n- [ ] משימה\n\n```js\nconst x = 1;\n```');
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
      editor.destroy();
      return dirs;
    }, mode);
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
  console.log('Hebrew catalog, locale switching and Vditor direction checks passed');
} finally {
  await browser.close();
}
