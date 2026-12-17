import { expect, test } from 'bun:test';
import { buildRagContext } from '../../../aiServer/ragContext';

const first = { id: 1, content: 'שלום', isRecycle: false, isArchived: false };
const second = { ...first, id: 2, content: 'Hello' };

test('chat includes each retrieved note once and preserves the source order', () => {
  const { notes, context } = buildRagContext([
    first,
    { ...first, id: 3, isRecycle: true },
    { ...second, id: 4, isArchived: true },
    second,
  ]);
  expect(notes).toEqual([first, second]);
  expect(context).toBe('This is the note content:\nשלום\nHello');
});

test('empty retrieval and inactive matches produce no note section', () => {
  expect(buildRagContext([]).context).toBe('');
  expect(buildRagContext([{ ...first, isRecycle: true }])).toEqual({ notes: [], context: '' });
});
