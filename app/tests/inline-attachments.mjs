import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const bundle = await build({
  stdin: { resolveDir: process.cwd(), loader: 'tsx', contents: `
    import { createRoot } from 'react-dom/client';
    import { flushSync } from 'react-dom';
    import { observable, runInAction } from 'mobx';
    import { NoteContent } from './app/src/components/BlinkoCard/noteContent';
    const root = createRoot(document.getElementById('root'));
    const attachments = observable(['a.png','b.png','c.png','d.pdf'].map(name => ({name,path:'/api/file/'+name,type:name.endsWith('png')?'image/png':'application/pdf'})));
    attachments.push({ name: 'my photo.png', path: '/api/s3file/folder/my photo.png', type: 'image/png' });
    window.moveFirst = () => runInAction(() => { attachments[0].path = '/api/file/new/a.png'; });
    window.render = (content, isShareMode, missing = false) => {
      flushSync(() => root.render(<NoteContent blinkoItem={{content, attachments: missing ? undefined : attachments}} isShareMode={isShareMode}/>));
      return [document.querySelectorAll('.markdown-image-wrapper').length, document.querySelector('footer').textContent];
    };
  ` },
  tsconfig: 'app/tsconfig.json', jsx: 'automatic', bundle: true, write: false, loader: { '.css': 'empty' },
  plugins: [{name:'isolate-note', setup(b) {
    const mocks = {
      '@/lib/helper': 'export const helper={getFileType:type=>type.split("/")[0]}',
      '@/store': 'export const RootStore={Get:()=>({textDirection:{value:"rtl"},tokenData:{}})}',
      '@/store/blinkoStore':'export class BlinkoStore {}',
      '@/store/baseStore':'export class BaseStore {}',
      '@/store/user':'export class UserStore {}',
      '@/lib/blinkoEndpoint':'export const getBlinkoFileUrl=src=>src, getBlinkoEndpoint=()=>"https://blinko.test/"',
      '../Common/AttachmentRender':'export const FilesAttachmentRender=({files})=>{window.gallery=files;return <footer>{files.map(f=>f.name).join(",")}</footer>}',
      './referencesContent':'export const ReferencesContent=()=>null',
      '@heroui/react':'export const Image=()=>null',
      'react-photo-view':'export const PhotoView=({children})=>children, PhotoProvider=PhotoView',
      'react-router-dom':'export const useLocation=()=>({pathname:"/"}), useNavigate=()=>()=>{}',
    };
    for(const name of ['Code','ListItem','LinkPreview','MermaidWrapper','MarkmapWrapper','EchartsWrapper','TableWrapper']){
      mocks['./'+name]='export const '+name+'=()=>null';
    }
    b.onResolve({filter:/.*/}, args => Object.hasOwn(mocks,args.path) ? {path:args.path,namespace:'mock'} : undefined);
    b.onLoad({filter:/.*/,namespace:'mock'}, args => ({contents:mocks[args.path],resolveDir:process.cwd(),loader:'jsx'}));
  }}],
});
const browser = await chromium.launch({channel:process.env.BROWSER_CHANNEL});
try {
  const page = await browser.newPage();
  page.on('pageerror', error => console.error(error.message));
  await page.setContent('<div id="root"></div>');
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  for (const shared of [true,false]) {
    const content = '![א](/api/file/a.png)\n\n<img src="/api/file/b.png">\n\n[c](/api/file/c.png)\n\n`![c](/api/file/c.png)`\n\n[d](/api/file/d.pdf)';
    assert.deepEqual(await page.evaluate(args=>window.render(...args),[content,shared]),[2,'c.png,d.pdf,my photo.png']);
    assert.deepEqual(await page.evaluate(value=>window.render('plain',value),shared),[0,'a.png,b.png,c.png,d.pdf,my photo.png']);
    const variants = '![a](https://blinko.test/api/file/a.png?thumbnail=true)\n\n![b](./api/file/b.png)\n\n![photo](/api/s3file/folder/my%20photo.png)';
    assert.deepEqual(await page.evaluate(args=>window.render(...args),[variants,shared]),[3,'c.png,d.pdf']);
    const unrelated = '![remote](https://elsewhere.test/api/file/a.png)\n\n![old](/api/file/old/b.png)\n\n![other](/api/s3file/c.png)\n\n![bad](/api/file/%zz.png)';
    assert.deepEqual(await page.evaluate(args=>window.render(...args),[unrelated,shared]),[4,'a.png,b.png,c.png,d.pdf,my photo.png']);
  }
  for (const missing of [true, false]) {
    assert.ok(await page.evaluate(missing => {
      window.render('![a](/api/file/a.png)', false, missing);
      const previous = window.gallery;
      window.render('![a](/api/file/a.png)', true, missing);
      return previous === window.gallery;
    }, missing));
  }
  await page.evaluate(() => window.moveFirst());
  await page.waitForFunction(() => document.querySelector('footer').textContent.startsWith('a.png,'), null, {timeout: 3000});
} finally {
  await browser.close();
}
