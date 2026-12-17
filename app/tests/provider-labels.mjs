import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import i18next from 'i18next';

const locales = new URL('../public/locales/', import.meta.url);
for (const entry of await readdir(locales, { withFileTypes: true })) {
  if (!entry.isDirectory()) continue;
  const lng = entry.name;
  const translation = JSON.parse(await readFile(new URL(lng + '/translation.json', locales), 'utf8'));
  if (!Object.hasOwn(translation, 'sign-in-with-provider')) continue;
  const i18n = i18next.createInstance();
  await i18n.init({ lng, fallbackLng: false, resources: { [lng]: { translation } } });
  const label = i18n.t('sign-in-with-provider', { provider: 'Example SSO' });
  assert.ok(label.includes('Example SSO'), lng + ' failed to interpolate the sign-in provider');
}
