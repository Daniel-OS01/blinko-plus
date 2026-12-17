import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const bundle = await build({
  stdin: {
    contents: `
      import { createElement } from 'react';
      import { createRoot } from 'react-dom/client';
      import { flushSync } from 'react-dom';
      import { LoadingAndEmpty } from './app/src/components/Common/LoadingAndEmpty';
      const root = createRoot(document.getElementById('root'));
      export function render(isLoading, isEmpty) {
        flushSync(() => root.render(createElement(LoadingAndEmpty, { isLoading, isEmpty, emptyMessage: 'Empty' })));
        return [document.querySelectorAll('svg').length, document.body.innerText.trim()];
      }
    `,
    resolveDir: process.cwd(),
  },
  jsx: 'automatic', tsconfig: 'app/tsconfig.json', bundle: true, write: false, globalName: 'fixture',
});
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge' });
try {
  const page = await browser.newPage();
  await page.setContent('<div id="root"></div>');
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  assert.deepEqual(await page.evaluate(() => fixture.render(true, false)), [1, '']);
  assert.deepEqual(await page.evaluate(() => fixture.render(false, false)), [0, '']);
  assert.deepEqual(await page.evaluate(() => fixture.render(false, true)), [1, 'Empty']);
} finally {
  await browser.close();
}
