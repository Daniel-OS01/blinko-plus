import { describe, expect, test } from 'bun:test';
import { appendTag, createTagPathRemover, createTagPathRenamer } from '../../../lib/tagRename';

describe('createTagPathRenamer', () => {
  test('renames a root tag and its descendants without changing similar tags', () => {
    const rename = createTagPathRenamer('work', 'office');
    expect(rename('#work #work/project\n#work/project/draft #workshop #workshop/project')).toBe(
      '#office #office/project\n#office/project/draft #workshop #workshop/project',
    );
  });

  test('matches a nested path and retains the rest of each descendant path', () => {
    const rename = createTagPathRenamer('work/project', 'work/plan');
    expect(rename('#work #work/project #work/project/draft #work/projects #personal/project')).toBe(
      '#work #work/plan #work/plan/draft #work/projects #personal/project',
    );
  });

  test('treats regex metacharacters and replacement placeholders literally', () => {
    const rename = createTagPathRenamer('a+b', 'cost$&');
    expect(rename('#a+b #a+b/child #aaab')).toBe('#cost$& #cost$&/child #aaab');
  });
});

describe('createTagPathRemover', () => {
  test('removes a root tag and its subtree without touching similar tags', () => {
    const remove = createTagPathRemover('art');
    expect(remove('a #art b #smart c #work/art d #artist e #art/history')).toBe(
      'a  b #smart c #work/art d #artist e ',
    );
  });

  test('keeps the parent path when a nested tag is removed', () => {
    const remove = createTagPathRemover('work/art');
    expect(remove('#work/art #work/art/old #work/artist #art')).toBe('#work #work #work/artist #art');
  });

  test('matches Hebrew tags only up to a tag boundary', () => {
    const remove = createTagPathRemover('עבודה');
    expect(remove('#עבודה\n#עבודה/פגישות #עבודהחדשה #בית/עבודה\n#עבודה')).toBe(
      '\n #עבודהחדשה #בית/עבודה\n',
    );
    expect(createTagPathRemover('עבודה/פגישות')('#עבודה #עבודה/פגישות #עבודה/פגישותיי')).toBe(
      '#עבודה #עבודה #עבודה/פגישותיי',
    );
  });

  test('leaves a tag followed by punctuation, which is indexed as a different tag', () => {
    const remove = createTagPathRemover('art');
    expect(remove('#art, #art. (#art) url#art #art')).toBe('#art, #art. (#art) url#art ');
  });

  test('treats regex metacharacters and placeholders literally', () => {
    expect(createTagPathRemover('a+b(c)')('#a+b(c) #aab(c) #a+b(c)/d')).toBe(' #aab(c) ');
    expect(createTagPathRemover('cost$&/x')('#cost$&/x #cost$&')).toBe('#cost$& #cost$&');
  });

  test('treats fenced code like the renamer does', () => {
    expect(createTagPathRemover('work')('```\n#work\n```')).toBe('```\n\n```');
    expect(createTagPathRenamer('work', 'x')('```\n#work\n```')).toBe('```\n#x\n```');
  });
});

test('adding a tag keeps closing code fences and table rows intact', () => {
  expect(appendTag('פתק קצר', 'עבודה')).toBe('פתק קצר #עבודה');
  expect(appendTag('```js\nx()\n```', 'עבודה')).toBe('```js\nx()\n```\n\n#עבודה');
  expect(appendTag('| א | ב |\n| - | - |\n| 1 | 2 |\n', 'עבודה')).toBe('| א | ב |\n| - | - |\n| 1 | 2 |\n\n#עבודה');
});
