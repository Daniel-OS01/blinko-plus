import { mock } from 'bun:test';
import assert from 'node:assert/strict';
import dayjs from '../src/lib/dayjs';

const config = { value: { isOrderByCreateTime: true, timeFormat: 'YYYY-MM-DD' } };
mock.module('../src/store', () => ({ RootStore: { Get: () => ({config}) } }));
mock.module('../src/store/blinkoStore', () => ({ BlinkoStore: class {} }));
mock.module('../src/store/user', () => ({ UserStore: class {} }));
mock.module('../src/lib/i18n', () => ({ default: { t: key => key } }));
mock.module('../src/lib/blinkoEndpoint', () => ({ getBlinkoFileUrl: path => path }));
const { compactTime, getDisplayTime } = await import('../src/lib/helper');
for (const order of [true, false]) {
  config.value.isOrderByCreateTime = order;
  assert.equal(getDisplayTime('2025-01-01', '2025-01-02'), '2025-01-02');
  assert.equal(getDisplayTime('2025-01-01', undefined), '2025-01-01');
}
config.value.timeFormat = 'relative';
for (const language of ['he', 'en']) {
  dayjs.locale(language);
  const edited = dayjs().subtract(2, 'minute');
  assert.equal(getDisplayTime('2025-01-01', edited.toDate()), edited.fromNow());
}
console.log('Modification time, creation fallback and relative Hebrew and English passed');

const now = Date.UTC(2026, 11, 18, 12);
const nineMinutesAgo = now - 9 * 60000;
assert.equal(compactTime(nineMinutesAgo, 'en', now), '9 min');
assert.equal(compactTime(new Date(nineMinutesAgo), 'he', now), '9 דק׳');
assert.equal(compactTime(now - 59000, 'en', now), 'now');
assert.equal(compactTime(now - 3600000, 'en', now), '1 hr');
assert.equal(compactTime(now - 86400000, 'en', now), '1 day');
assert.equal(compactTime(now + 60000, 'en', now), '');
assert.equal(compactTime(undefined, 'en', now), '');
console.log('Compact timestamps passed');
