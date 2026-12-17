import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const bundle = await build({ stdin: { loader: 'tsx', resolveDir: process.cwd(), contents: `
  import {createRoot} from 'react-dom/client';
  import {useAutosave} from './app/src/components/Common/Editor/useAutosave';
  import {NoteAutosaves} from './app/src/store/noteAutosave';
  import {observable} from 'mobx';
  const host = {
    account: () => '1', warn: key => window.warning = key, acknowledged(id, data, created, closed, updatedAt) { window.savedTime = updatedAt; },
    read: async () => window.remote ?? 'ראשונה',
    findCreation: async () => window.found,
    write: async data => {
      window.calls.push(data);
      if (window.fail) throw Error();
      if (window.hold) await new Promise(resolve => window.release = resolve);
      return {id:data.id ?? 55, updatedAt: new Date('2026-12-18T01:02:03Z')};
    },
  };
  window.calls = [];
  window.guard = {};
  window.start = (id) => {
    const queue = new NoteAutosaves(host);
    window.writer = queue.open(id, 'ראשונה');
    window.resume = () => queue.resume();
    const store = {vditor: window.editor, files: [], references: observable.array([]), noteType: 0};
    window.store = store;
    function Harness() {
      const draft = useAutosave(store, {
        stage: data => writer.stage(data), flush: () => writer.flush(), finish: () => writer.finish(),
      }, value => window.local = value, '', window.guard, () => {});
      window.capture = draft.input;
      return null;
    }
    window.root = createRoot(document.querySelector('#app'));
    root.render(<Harness/>);
  };
` }, bundle:true, write:false, jsx:'automatic' });
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL });
try {
  const p = await browser.newPage();
  p.setDefaultTimeout(4000);
  await p.route('**/*', route => {
    const path = new URL(route.request().url()).pathname;
    return path.startsWith('/dist/') ? route.fulfill({path:'node_modules/vditor'+path}) :
      route.fulfill({contentType:'text/html',body:'<div id="editor"></div><div id="app"></div>'});
  });
  async function mount(id) {
    await p.goto('https://blinko.test/');
    await p.addStyleTag({path:'node_modules/vditor/dist/index.css'});
    await p.addScriptTag({path:'node_modules/vditor/dist/index.min.js'});
    await p.addScriptTag({content:bundle.outputFiles[0].text});
    await p.evaluate(async id => {
      window.editor = await new Promise(resolve => {
        const ed = new Vditor('editor',{ mode:'ir', cdn:location.origin, lang:'en_US', cache:{enable:false},after:()=>resolve(ed) });
      });
      editor.setValue('ראשונה');
      const el = document.querySelector('.vditor-ir [contenteditable=true]');
      el.focus();
      getSelection().collapse(el.querySelector('p').firstChild,6);
      el.addEventListener('input', () => window.capture(), true);
      start(id);
    },id);
    await p.waitForFunction(() => !!window.capture);
  }
  await mount(7);
  await p.keyboard.press('Enter');
  const session = await p.context().newCDPSession(p);
  await session.send('Input.imeSetComposition',{text:'אחרונה',selectionStart:6,selectionEnd:6});
  const draft = await p.evaluate(() => JSON.parse(localStorage.getItem('blinko:pending:1:7')).data.content);
  assert.equal(draft, await p.evaluate(() => editor.getValue()));
  assert.match(draft,/ראשונה\s+אחרונה/);
  assert.equal(await p.evaluate(() => guard.current()),true);
  assert.equal(await p.evaluate(() => calls.at(-1).content),draft);
  assert.equal(await p.evaluate(() => savedTime.toISOString()), '2026-12-18T01:02:03.000Z');
  await p.evaluate(() => store.references.push(3));
  await p.waitForFunction(() => calls.at(-1).references.includes(3));
  await mount();
  await p.evaluate(() => {
    window.hold=true;
    editor.setValue('א'); capture(); dispatchEvent(new Event('pagehide'));
    editor.setValue('אב'); capture(); editor.setValue('אבג'); capture();
    root.unmount(); window.hold=false; release();
  });
  await p.waitForFunction(() => calls.length===2);
  assert.deepEqual(await p.evaluate(() => calls.map(x=>[x.id,x.content.trim()])),[[undefined,'א'],[55,'אבג']]);
  await mount(7);
  await p.evaluate(() => { window.fail=true; editor.setValue('חדש'); capture(); guard.current(); });
  await p.waitForFunction(() => warning==='autosave-pending');
  await mount(7);
  await p.evaluate(() => { window.remote='conflicting'; resume(); });
  await p.waitForFunction(() => warning==='autosave-conflict');
  assert.equal(await p.evaluate(() => calls.length),0);
  await p.evaluate(() => { window.remote='ראשונה'; resume(); });
  await p.waitForFunction(() => calls.length===1);
  assert.equal(await p.evaluate(() => calls[0].content.trim()),'חדש');
  await mount();
  await p.evaluate(() => { window.fail=true; editor.setValue('חדש'); capture(); guard.current(); });
  await p.waitForFunction(() => warning==='autosave-pending');
  await mount();
  await p.evaluate(() => { window.found=90; resume(); });
  await p.waitForFunction(() => calls.length===1);
  assert.equal(await p.evaluate(() => calls[0].id),90);
  console.log('Hebrew IME, immediate draft, Back, references, pagehide, unmount, serialized create, recovery and conflicts passed');
} finally { await browser.close(); }
