import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const bundle = await build({
  stdin: { resolveDir: process.cwd(), loader: 'tsx', contents: `
    import { createRoot } from 'react-dom/client';
    import { TagListPanel } from './app/src/components/Common/TagListPanel';
    import { Modal, ModalContent, ModalBody } from '@heroui/modal';
    window.events = [];
    createRoot(document.getElementById('fixture')).render(<TagListPanel/>);
    window.modal = () => createRoot(document.getElementById('dialog')).render(
      <Modal isOpen disableAnimation><ModalContent><ModalBody><button id="choose">Select</button></ModalBody></ModalContent></Modal>
    );
  ` },
  jsx: 'automatic', bundle: true, write: false, define: { 'process.env.NODE_ENV': '"production"' },
  plugins: [{name:'fixture', setup(b){
    b.onResolve({filter:/.*/}, args => {
      if (args.importer.endsWith('TagListPanel.tsx') && !['react','react/jsx-runtime','react-accessible-treeview'].includes(args.path)) return {path:'stub',namespace:'fixture'};
    });
    b.onLoad({filter:/.*/,namespace:'fixture'},()=>({loader:'tsx',resolveDir:process.cwd(),contents:`
      export const observer = c => c, RootStore = {Get: () => ({
        tagList:{value:{listTags:[{id:1,name:'Group',metadata:{icon:'⭐'},children:[{id:2,name:'Child',children:[]}]}]}},
        noteListFilterConfig:{},updateTagFilter:id=>window.events.push(id)
      })};
      export const Icon = ({ icon,className }) => <span className={className} data-icon={icon}>{icon.startsWith('gravity')?'▶':'#'}</span>;
      export const eventBus={emit:e=>window.events.push(e)},useTheme=()=>({}),useMediaQuery=q=>matchMedia(q).matches,
        useSearchParams=()=>[new URLSearchParams()], useTranslation=()=>({t:k=>k}),useNavigate=()=>()=>{},
        SideBarItem='flex ', Dropdown=()=>null, DropdownTrigger=Dropdown, DropdownMenu=Dropdown, DropdownItem=Dropdown,
        Input=Dropdown, Button=Dropdown, AiStore={},DialogStore={},BlinkoStore={},BaseStore={},api={},PromiseCall=()=>{},
        ShowUpdateTagDialog=()=>{},EmojiStyle={},Theme={},useLocation=()=>({});
      export default Dropdown;
    `}));
  }}],
});
const css = (await readdir('dist/public/assets')).find(n=>/^index-.*css$/.test(n));
const editor = await readFile('app/src/components/BlinkoCard/FullscreenEditor.tsx','utf8');
const overlay = editor.match(/className="(fixed inset-0 [^"]+)"/)[1];
const browser = await chromium.launch({channel:process.env.BROWSER_CHANNEL || 'msedge'});
try {
  for (const width of [375,1280]) for (const dir of ['rtl','ltr']) {
    const page = await browser.newPage({viewport:{width,height:800}});
    page.setDefaultTimeout(3000);
    page.on('pageerror',err=>console.log(err.message));
    await page.setContent('<html dir="'+dir+'"><body><div id="fixture"></div><div id="dialog"></div></body></html>');
    await page.addStyleTag({path:'dist/public/assets/'+css});
    await page.addScriptTag({content:bundle.outputFiles[0].text});
    const caret = page.locator('[data-icon="gravity-ui:caret-right"]');
    await caret.waitFor();
    assert.equal(await caret.evaluate(el=>getComputedStyle(el).rotate),dir==='rtl'?'180deg':'none');
    assert.ok((await page.locator('#fixture').innerText()).includes('⭐'));
    await page.locator('[title="Group"]').click();
    await page.locator('[data-icon="gravity-ui:caret-down"]').waitFor();
    assert.deepEqual(await page.evaluate(()=>events),[1]);
    await page.locator('[title="Child"]').click();
    assert.deepEqual(await page.evaluate(()=>events),width<768?[1,2,'close-sidebar']:[1,2]);
    await page.evaluate(className=>{
      const el=document.createElement('div');el.className=className;document.body.append(el);window.modal();
    },overlay);
    await page.locator('#choose').click();
    console.log('PASS',width,dir);
    await page.close();
  }
}finally{await browser.close()}
