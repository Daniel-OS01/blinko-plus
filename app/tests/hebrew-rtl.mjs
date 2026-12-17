import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const catalog = async lang => JSON.parse(await readFile('app/public/locales/' + lang + '/translation.json', 'utf8'));
const en = await catalog('en');
const he = await catalog('he');
assert.deepEqual(Object.keys(he).sort(), Object.keys(en).sort());
const tokens = text => (text.match(/\$?\{+[^}]+\}+/g) || []).sort();
for (const [key, value] of Object.entries(en)) {
  assert.equal(Boolean(he[key]), Boolean(value), key);
  assert.deepEqual(tokens(he[key]), tokens(value), key);
}

const bundle = await build({
  stdin: {
    contents: `
      export { default as i18n } from './app/src/lib/i18n';
      export { default as dayjs } from './app/src/lib/dayjs';
      export { applyDirection, layoutDirection } from './app/src/lib/textDirection';
      import { useTextDirection } from './app/src/lib/textDirection';
      import { createElement } from 'react';
      import { createRoot } from 'react-dom/client';
      function Note({ direction }) {
        return createElement('div', { ref: useTextDirection(direction), className: 'markdown-body' });
      }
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
    if (path === '/') return route.fulfill({ contentType: 'text/html', body: '<html dir="rtl"><div id="editor"></div><div id="note"></div>' });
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
      editor.destroy();
      return dirs;
    }, mode);
    assert.deepEqual(result, [['rtl', 'ltr'], ['rtl', 'rtl'], ['ltr', 'ltr']], mode);
  }
  await page.evaluate(async () => { await testApp.i18n.changeLanguage('en'); });
  assert.deepEqual(await locale(), ['en', 'rtl', 'en', 'Notes']);
  assert.deepEqual(await page.evaluate(() => ['rtl', 'auto', 'ltr'].map(value =>
    testApp.layoutDirection(value, testApp.i18n.dir('en')))), ['rtl', 'ltr', 'ltr']);
  await note.locator('p').first().evaluate(el => { el.textContent = 'שלום'; });
  assert.deepEqual(await directions(), ['rtl', 'ltr', 'rtl', 'ltr']);
  console.log('Hebrew catalog, locale switching and Vditor direction checks passed');
} finally {
  await browser.close();
}
