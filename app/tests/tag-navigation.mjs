import assert from 'node:assert/strict';
import { readdir } from 'node:fs/promises';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const bundle = await build({
  stdin: { resolveDir: process.cwd(), loader: 'tsx', contents: `
    import { createRoot } from 'react-dom/client';
    import { TagListPanel } from './app/src/components/Common/TagListPanel';
    window.events = [];
    createRoot(document.getElementById('fixture')).render(<TagListPanel/>);
  ` },
  jsx: 'automatic', bundle: true, write: false, define: { 'process.env.NODE_ENV': '"production"' },
  plugins: [{name:'fixture', setup(b){
    b.onResolve({filter:/.*/}, args => {
      if (args.importer.endsWith('TagListPanel.tsx') && !['react','react/jsx-runtime','react-accessible-treeview'].includes(args.path)) return {path:'stub',namespace:'fixture'};
    });
    b.onLoad({filter:/.*/,namespace:'fixture'},()=>({loader:'tsx',resolveDir:process.cwd(),contents:`
      export const observer = c => c, RootStore = {Get: () => ({
        tagList:{value:{listTags:[
          {id:1,name:'Group',metadata:{icon:'⭐'},children:[{id:2,name:'Child',children:[]}]},
          {id:3,name:'Plain',metadata:{icon:null},children:[
            {id:4,name:'Star',metadata:{icon:'ri:star-line'},children:[]},
            {id:5,name:'Default',children:[]}
          ]}
        ]}},
        noteListFilterConfig:{}
      })};
      export const Icon = ({ icon,className,width,height }) => <span style={{width,height}} className={className} data-icon={icon}>{icon.startsWith('gravity')?'▶':'#'}</span>;
      export const eventBus={emit:e=>window.events.push(e)},useTheme=()=>({}),useMediaQuery=q=>matchMedia(q).matches,
        useSearchParams=()=>[new URLSearchParams()], useTranslation=()=>({t:k=>k}),useNavigate=()=>(url,options)=>window.events.push([url,options]),
        SideBarItem='flex items-center gap-2 ', Dropdown=()=>null, DropdownTrigger=Dropdown, DropdownMenu=Dropdown, DropdownItem=Dropdown,
        Input=Dropdown, Button=Dropdown, AiStore={},DialogStore={},BlinkoStore={},BaseStore={},api={},PromiseCall=()=>{},
        ShowUpdateTagDialog=()=>{},EmojiStyle={},Theme={},useLocation=()=>({});
      export default Dropdown;
    `}));
  }}],
});
const css = (await readdir('dist/public/assets')).find(n=>/^index-.*css$/.test(n));
assert.ok(css, 'Build the web app before running tag navigation tests');

async function iconOffset(label, expectedIcon) {
  return label.evaluate((el, icon) => {
    const icons = el.previousElementSibling;
    if (icons.childElementCount !== 1 || icons.firstElementChild.dataset.icon !== icon) {
      throw new Error('Expected a single ' + icon + ' before ' + el.title);
    }
    // The row's direction. The name follows its own text.
    const edge = getComputedStyle(icons).direction === 'rtl' ? 'right' : 'left';
    return Math.abs(el.getBoundingClientRect()[edge] - icons.getBoundingClientRect()[edge]);
  }, expectedIcon);
}

const browser = await chromium.launch({channel:process.env.BROWSER_CHANNEL});
try {
  for (const width of [375, 767, 768, 1280]) for (const dir of ['rtl', 'ltr']) {
    const page = await browser.newPage({viewport:{width,height:800}});
    page.setDefaultTimeout(3000);
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));
    await page.setContent('<html dir="'+dir+'"><body><div id="fixture"></div></body></html>');
    await page.addStyleTag({path:'dist/public/assets/'+css});
    await page.addScriptTag({content:bundle.outputFiles[0].text});

    const plain = page.locator('[title="Plain"]');
    await plain.waitFor();
    assert.equal(await iconOffset(plain, 'gravity-ui:caret-right'), 28);
    const carets = page.locator('[data-icon="gravity-ui:caret-right"]');
    assert.equal(await carets.count(), 2);
    assert.equal(await carets.first().evaluate(el => getComputedStyle(el).rotate), dir === 'rtl' ? '180deg' : 'none');
    assert.ok((await page.locator('#fixture').innerText()).includes('⭐'));

    await plain.click();
    await page.locator('[data-icon="gravity-ui:caret-down"]').waitFor();
    const expected = [['/?path=all&tagId=3', { replace: true }]];
    assert.deepEqual(await page.evaluate(() => window.events), expected);
    const star = page.locator('[title="Star"]');
    assert.equal(await iconOffset(star, 'ri:star-line'), 30);
    assert.equal(await iconOffset(page.locator('[title="Default"]'), 'mingcute:hashtag-line'), 28);
    await star.click();
    expected.push(['/?path=all&tagId=4', { replace: true }]);
    if (width < 768) expected.push('close-sidebar');
    assert.deepEqual(await page.evaluate(() => window.events), expected);
    assert.deepEqual(errors, []);
    console.log('PASS tag navigation', width, dir);
    await page.close();
  }
} finally {
  await browser.close();
}
