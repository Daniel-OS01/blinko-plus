import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const bundle = await build({
  stdin: { resolveDir: process.cwd(), contents: `
    import { setAnimationSpeed, dialogTransition } from './app/src/lib/animation';
    import { MotionGlobalConfig as framer } from 'framer-motion';
    import { MotionGlobalConfig as motion } from 'motion/react';
    window.speed = setAnimationSpeed;
    window.inspectMotion = () => {
      const css = getComputedStyle(document.querySelector('button'));
      return [document.documentElement.dataset.motion, framer.skipAnimations, motion.skipAnimations,
        css.transitionDuration, css.animationName, dialogTransition(0.6).duration];
    };
  ` },
  bundle: true, write: false, define: { 'process.env.NODE_ENV': '"production"' },
});
const css = await readFile('app/src/styles/globals.css', 'utf8');
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL });
try {
  const page = await browser.newPage();
  await page.route('**/*', route => route.fulfill({
    contentType: 'text/html',
    body: '<style>@keyframes fade {from {opacity: 0}} .transition {transition: color .4s; animation: fade 1s infinite}</style><button class="transition">Test</button>',
  }));
  const load = async () => {
    await page.goto('https://blinko.test/');
    await page.addStyleTag({ content: css.slice(css.indexOf('/* Animation preference')) });
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
  };
  const inspect = () => page.evaluate(() => window.inspectMotion());
  const normal = ['normal', false, false, '0.4s', 'fade', 0.6];
  const off = ['off', true, true, '0s', 'none', 0];
  await load();
  assert.deepEqual(await inspect(), normal);
  await page.evaluate(() => window.speed('fast'));
  assert.deepEqual(await inspect(), ['fast', false, false, '0.09s', 'fade', 0.09]);
  await page.evaluate(() => window.speed('off'));
  assert.deepEqual(await inspect(), off);
  await load();
  assert.deepEqual(await inspect(), off);
  await page.evaluate(() => window.speed('normal'));
  assert.deepEqual(await inspect(), normal);
  console.log('Animation preference passed with Normal, Fast, Off, reload and reset');
} finally {
  await browser.close();
}
