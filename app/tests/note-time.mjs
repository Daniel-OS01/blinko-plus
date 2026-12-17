import { mock } from 'bun:test';
import assert from 'node:assert/strict';
import dayjs from '../src/lib/dayjs';

const config = { value: { isOrderByCreateTime: true, timeFormat: 'YYYY-MM-DD' } };
mock.module('../src/store', () => ({ RootStore: { Get: () => ({config}) } }));
mock.module('../src/store/blinkoStore', () => ({ BlinkoStore: class {} }));
mock.module('../src/store/user', () => ({ UserStore: class {} }));
mock.module('../src/lib/i18n', () => ({ default: { t: key => key } }));
mock.module('../src/lib/blinkoEndpoint', () => ({ getBlinkoFileUrl: path => path }));
const { getDisplayTime } = await import('../src/lib/helper');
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
