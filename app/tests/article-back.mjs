import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const bundle = await build({
  stdin: { resolveDir: process.cwd(), loader: 'tsx', contents: `
    import { StrictMode, useState } from 'react';
    import { createRoot } from 'react-dom/client';
    import { useArticleBack } from './app/src/components/BlinkoCard/useArticleBack';
    function Article({close}) {
      useArticleBack(() => !window.blocked, close);
      return <button onClick={close}>Close</button>;
    }
    function App() {
      const [open, setOpen] = useState(false);
      return open ? <Article close={() => setOpen(false)}/> : <button onClick={() => setOpen(true)}>Open</button>;
    }
    createRoot(document.body.appendChild(document.createElement('div'))).render(<StrictMode><App/></StrictMode>);
  ` },
  jsx: 'automatic', bundle: true, write: false,
});
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL });
try {
  const page = await browser.newPage({ viewport: {width: 390, height: 800}, hasTouch: true });
  page.setDefaultTimeout(4000);
  await page.route('**/*', route => route.fulfill({ contentType: 'text/html', body: '<body></body>' }));
  await page.goto('https://blinko.test/settings');
  await page.evaluate(() => history.pushState({ idx: 1, key: 'list' }, '', '/?path=notes#list'));
  await page.addScriptTag({content: bundle.outputFiles[0].text});
  const open = page.getByText('Open');
  const close = page.getByText('Close');
  await open.tap();
  await page.waitForFunction(() => history.state?.blinkoArticle);
  await page.evaluate(() => history.pushState({modal: true}, ''));
  await page.goBack();
  await close.waitFor();
  await page.evaluate(() => { window.blocked = true; });
  await page.goBack();
  await page.waitForFunction(() => history.state?.blinkoArticle);
  await close.waitFor();
  await page.evaluate(() => { window.blocked = false; });
  await page.goBack();
  await open.waitFor();
  assert.equal(page.url(), 'https://blinko.test/?path=notes#list');
  assert.deepEqual(await page.evaluate(() => history.state), {idx: 1, key: 'list'});
  await open.tap();
  await page.waitForFunction(() => history.state?.blinkoArticle);
  await close.tap();
  await page.waitForFunction(() => !history.state?.blinkoArticle);
  await page.goBack();
  assert.equal(page.url(), 'https://blinko.test/settings');
  console.log('Article Back, nested modal, leave guard and explicit close passed');
} finally {
  await browser.close();
}
