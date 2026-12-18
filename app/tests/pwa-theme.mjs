import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const root = new URL('../../dist/public/', import.meta.url);
const read = file => readFile(new URL(file, root), 'utf8');
const html = await read('index.html');
const manifest = JSON.parse(await read('manifest.json'));
assert.equal(manifest.theme_color, '#1C1C1E');
assert.equal(manifest.background_color, manifest.theme_color);
assert.match(await read('sw.js'), /manifest\.json/);
assert.match(html, /registerSW\.js/);

const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL });
try {
  for (const [saved, system, expected] of [
    ['dark', 'light', 'dark'],
    ['light', 'dark', 'light'],
    ['system', 'dark', 'dark'],
    [null, 'light', 'light'],
  ]) {
    const page = await browser.newPage({ colorScheme: system });
    // Exercise the install page before the application bundle or account data loads.
    await page.route('**/*', route => route.request().isNavigationRequest()
      ? route.fulfill({ contentType: 'text/html', body: html })
      : route.abort());
    await page.addInitScript(value => {
      if (value) localStorage.setItem('userTheme', value);
    }, saved);
    await page.goto('https://blinko.test/');
    assert.equal(await page.locator('link[rel=manifest]').getAttribute('href'), '/manifest.json');
    assert.equal(await page.locator('meta[name=theme-color]').getAttribute('content'),
      expected === 'dark' ? manifest.theme_color : '#F8F8F8');
    assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme), expected);
    await page.close();
  }
  console.log('PWA install colors and startup theme checks passed');
} finally {
  await browser.close();
}
