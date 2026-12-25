import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const bundle = await build({
  stdin: {
    contents: `
      export { applyDirection } from './app/src/lib/textDirection';
      export { scrollArrows } from './app/src/lib/scrollArrows';
    `,
    resolveDir: process.cwd(),
  },
  tsconfig: 'app/tsconfig.json', bundle: true, write: false, globalName: 'testApp',
});
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL });
try {
  const page = await browser.newPage();
  await page.setContent('<html dir="rtl"><div id="note"></div><div id="tabs" style="width:100px;overflow:auto;white-space:nowrap"><div style="display:inline-block;width:300px;height:10px"></div></div>');
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const quotes = await page.evaluate(() => {
    const note = document.getElementById('note');
    note.innerHTML = '<blockquote><p>ציטוט</p></blockquote><blockquote><p>A quote</p></blockquote>' +
      '<blockquote><ul><li>פריט</li></ul></blockquote>';
    testApp.applyDirection(note, 'auto');
    return [...note.querySelectorAll('blockquote')].map(el => getComputedStyle(el).direction);
  });
  assert.deepEqual(quotes, ['rtl', 'ltr', 'rtl']);
  for (const dir of ['rtl', 'ltr']) {
    const arrows = await page.evaluate(dir => {
      const tabs = document.getElementById('tabs');
      tabs.dir = dir;
      const max = tabs.scrollWidth - tabs.clientWidth;
      const sign = dir === 'rtl' ? -1 : 1;
      return [0, 100, max].map(distance => {
        tabs.scrollLeft = sign * distance;
        return testApp.scrollArrows(tabs.scrollLeft, max, dir === 'rtl');
      });
    }, dir);
    // At the start, in the middle and at the end, mirrored between directions.
    const start = { left: dir === 'rtl', right: dir === 'ltr' };
    const end = { left: dir === 'ltr', right: dir === 'rtl' };
    assert.deepEqual(arrows, [start, { left: true, right: true }, end]);
  }
} finally {
  await browser.close();
}
console.log('rtl-fixes: ok');
