import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const bundle = await build({
  stdin: { resolveDir: process.cwd(), loader: 'tsx', contents: `
    import { createRoot } from 'react-dom/client';
    import { Modal, ModalContent, ModalBody } from '@heroui/modal';
    createRoot(document.getElementById('dialog')).render(
      <Modal isOpen disableAnimation>
        <ModalContent>
          <ModalBody>
            <button id="choose" onClick={() => { window.chosen = true; }}>Select</button>
          </ModalBody>
        </ModalContent>
      </Modal>
    );
  ` },
  jsx: 'automatic', bundle: true, write: false, define: { 'process.env.NODE_ENV': '"production"' },
});
const css = (await readdir('dist/public/assets')).find(name => /^index-.*css$/.test(name));
assert.ok(css, 'Build the web app before running fullscreen modal tests');
const editor = await readFile('app/src/components/BlinkoCard/FullscreenEditor.tsx', 'utf8');
const overlay = editor.match(/className="(fixed inset-0 [^"]+)"/)?.[1];
assert.ok(overlay, 'Expected the fullscreen editor wrapper to be a fixed overlay');

const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL });
try {
  for (const width of [375, 1280]) for (const dir of ['rtl', 'ltr']) {
    const page = await browser.newPage({ viewport: { width, height: 800 } });
    page.setDefaultTimeout(3000);
    await page.setContent(`<html dir="${dir}"><body><div id="editor"></div><div id="dialog"></div></body></html>`);
    await page.addStyleTag({ path: 'dist/public/assets/' + css });
    const wrapper = page.locator('#editor');
    await wrapper.evaluate((el, classes) => { el.className = classes; }, overlay);
    assert.deepEqual(await wrapper.boundingBox(), { x: 0, y: 0, width, height: 800 });
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    await page.locator('#choose').click();
    assert.equal(await page.evaluate(() => window.chosen), true, 'Modal must receive clicks above fullscreen editor');
    console.log('PASS fullscreen modal', width, dir);
    await page.close();
  }
} finally {
  await browser.close();
}
