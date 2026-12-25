import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const bundle = await build({
  stdin: {
    contents: `
      export { applyDirection } from './app/src/lib/textDirection';
      export { scrollArrows } from './app/src/lib/scrollArrows';
      import { createElement as h } from 'react';
      import { createRoot } from 'react-dom/client';
      import { HeroUIProvider, DatePicker } from '@heroui/react';
      import { parseDateTime } from '@internationalized/date';
      import { SimpleCommentList, safeUA } from './app/src/components/BlinkoCard/commentButton';
      import { TagListPanel } from './app/src/components/Common/TagListPanel';
      export { safeUA };
      export const renderApp = () => createRoot(document.getElementById('app')).render(
        h(HeroUIProvider, { locale: 'he' },
          h(DatePicker, { label: 'Date', granularity: 'second', defaultOpen: true, defaultValue: parseDateTime('2026-12-25T10:38:09') }),
          h(SimpleCommentList, { blinkoItem: { comments: [{ id: 1, guestName: 'dana', content: 'Comment in English ואז עברית' }] } }),
          h(TagListPanel)));
    `,
    resolveDir: process.cwd(),
  },
  plugins: [{ name: 'isolate-components', setup(build) {
    const mocks = {
      '@/store': `export const RootStore = { Get: () => ({
        tagList: { value: { listTags: [{ id: 1, name: 'Welcome', children: [], metadata: {} }] } },
        routerList: [], noteListFilterConfig: {},
      }) }`,
      'react-router-dom': 'export const useNavigate = () => () => {}; export const useLocation = () => ({}); export const useSearchParams = () => [new URLSearchParams()]',
    };
    // The rest of the app is not under test; any other local module becomes an empty stand-in.
    build.onResolve({ filter: /.*/ }, ({ path, importer }) => {
      if (Object.hasOwn(mocks, path)) return { path, namespace: 'mock' };
      if (/components\/(BlinkoCard\/commentButton|Common\/TagListPanel)\.tsx$/.test(importer) && /^(@\/|@shared|\.)/.test(path)) return { path, namespace: 'mock' };
    });
    build.onLoad({ filter: /.*/, namespace: 'mock' }, ({ path }) => ({
      loader: 'js', contents: mocks[path] ?? 'module.exports = { Icon: () => null }',
    }));
  } }],
  jsx: 'automatic', define: { 'process.env.NODE_ENV': '"development"' },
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

  // The app's own stylesheets, plus the few utility classes the checks depend on.
  await page.setContent('<html dir="rtl"><body><div id="app"></div><div id="note" class="markdown-body"></div>' +
    '<div class="vditor"><div class="vditor-toolbar" style="direction:rtl"></div></div>');
  await page.addStyleTag({ path: 'node_modules/vditor/dist/index.css' });
  await page.addStyleTag({ content: await readFile('app/src/styles/vditor.css', 'utf8') });
  await page.addStyleTag({ content: await readFile('app/src/styles/direction.css', 'utf8') });
  await page.addStyleTag({ content: '.flex{display:flex}.w-full{width:100%}ul{list-style:none}' });
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  await page.evaluate(() => testApp.renderApp());
  await page.waitForSelector('[data-slot="input"] [data-type="hour"]');

  // Both the dialog field and the time input in the calendar popover.
  const times = await page.evaluate(() => ['input-field', 'input'].map(slot => {
    const field = document.querySelector(`[data-slot="${slot}"]:has([data-type="hour"])`);
    const box = type => field.querySelector(`[data-type="${type}"]`).getBoundingClientRect();
    return { x: ['hour', 'minute', 'second'].map(type => box(type).left), gap: field.getBoundingClientRect().right - box('second').right };
  }));
  for (const { x, gap } of times) {
    assert.ok(x[0] < x[1] && x[1] < x[2], 'time order ' + x);
    assert.ok(gap < 5, 'time sits at the right, gap ' + gap);
  }

  const panels = await page.evaluate(() => ['vditor-panel', 'vditor-hint'].map(name => {
    const toolbar = document.querySelector('.vditor-toolbar');
    toolbar.innerHTML = `<div class="vditor-toolbar__item"><button>x</button><div class="${name}" style="display:block;width:200px">menu` +
      '<div class="vditor-hint" style="display:block;width:50px">sub</div></div></div>';
    const [menu, sub] = toolbar.querySelectorAll('.vditor-panel, .vditor-hint');
    menu.style.animation = 'none';
    return { menu: menu.getBoundingClientRect().left - menu.parentElement.getBoundingClientRect().left, sub: getComputedStyle(sub).left };
  }));
  assert.ok(panels.every(({ menu }) => menu >= 0), 'menus open on screen ' + JSON.stringify(panels));
  // A menu inside a menu still opens beside its parent.
  assert.notEqual(panels[1].sub, '0px');

  // The name stays first (at the right), before every part of the comment.
  const comment = await page.evaluate(() => {
    const name = [...document.querySelectorAll('.text-primary')].find(el => el.textContent.includes('dana'));
    const rects = node => { const r = document.createRange(); r.selectNodeContents(node); return [...r.getClientRects()]; };
    return { name: Math.min(...rects(name).map(r => r.left)), text: Math.max(...rects(name.parentElement.lastChild).map(r => r.right)) };
  });
  assert.ok(comment.name >= comment.text, 'name first ' + JSON.stringify(comment));

  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('[title="Welcome"]')).direction), 'ltr');

  // Plain items, and the wrappers of a clickable task (ListItem.tsx).
  for (const [open, close] of [['', ''], ['<div><div>', '</div></div>']]) {
  const nested = await page.evaluate(([open, close]) => {
    const note = document.getElementById('note');
    const item = (text, children = '') => `<li>${open}${text}${children && `<ul>${children}</ul>`}${close}</li>`;
    note.innerHTML = `<ul>${item('English', item('עברית') + item('nested'))}${item('פריט', item('English') + item('מקונן'))}</ul>`;
    testApp.applyDirection(note, 'auto');
    const edge = (el, side) => Math.abs(el.getBoundingClientRect()[side] - note.getBoundingClientRect()[side]);
    const [english, he1, en1, hebrew, en2, he2] = note.querySelectorAll('li');
    return { top: [edge(english, 'left'), edge(hebrew, 'right')], mixed: [edge(he1, 'right'), edge(en2, 'left')], same: [edge(en1, 'left'), edge(he2, 'right')] };
  }, [open, close]);
  // Two levels in, whichever side the parent is on.
  assert.deepEqual(nested.mixed, nested.same);
  assert.ok(nested.mixed[0] > nested.top[0]);
  }

  const bars = await page.evaluate(() => {
    const note = document.getElementById('note');
    note.className = 'vditor-reset';
    note.innerHTML = '<blockquote><p>ציטוט</p></blockquote><blockquote><p>A quote</p></blockquote>';
    testApp.applyDirection(note, 'auto');
    return [...note.children].map(el => [getComputedStyle(el).borderLeftWidth, getComputedStyle(el).borderRightWidth].map(width => width !== '0px'));
  });
  assert.deepEqual(bars, [[false, true], [true, false]]);

  // A comment posted through the API has no browser, and may have no system either.
  const agents = await page.evaluate(() => [{ os: { name: 'Mac OS' }, browser: { name: 'Chrome' } }, { os: { name: 'Linux' }, browser: {} }, { os: {}, browser: {} }]
    .map(ua => testApp.safeUA(JSON.stringify(ua))));
  assert.deepEqual(agents, ['Mac OS Chrome', 'Linux', '']);
} finally {
  await browser.close();
}
console.log('rtl-fixes: ok');
