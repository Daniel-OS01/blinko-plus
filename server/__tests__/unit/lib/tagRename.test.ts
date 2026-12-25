import { describe, expect, test } from 'bun:test';
import { appendTag, createTagPathRemover, createTagPathRenamer } from '../../../lib/tagRename';
import { extractHashtags } from '../../../../shared/lib/hashtag';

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

  test('finds a tag next to punctuation, which stays in the text', () => {
    const remove = createTagPathRemover('art');
    expect(remove('#art, #art. (#art), url#art #art')).toBe(', . (#art), url#art ');
    expect(createTagPathRemover('בית/גינה')('#בית/גינה/עצים), #בית/גינה.')).toBe('#בית), #בית.');
    expect(createTagPathRenamer('עבודה', 'משרד')('(#עבודה), #עבודה. #עבודה/פגישות! #עבודהחדשה.')).toBe(
      '(#עבודה), #משרד. #משרד/פגישות! #עבודהחדשה.',
    );
  });

  test('treats regex metacharacters and placeholders literally', () => {
    expect(createTagPathRemover('a+b(c)')('#a+b(c) #aab(c) #a+b(c)/d')).toBe(' #aab(c) ');
    expect(createTagPathRemover('cost$&/x')('#cost$&/x #cost$&')).toBe('#cost$& #cost$&');
  });

  test('leaves fenced code alone, which is not indexed', () => {
    const work = '```\n#work\n``` #work';
    expect(createTagPathRemover('work')(work)).toBe('```\n#work\n``` ');
    expect(createTagPathRenamer('work', 'x')(work)).toBe('```\n#work\n``` #x');
    expect(createTagPathRenamer('עבודה', 'משרד')('#עבודה\n```\n#עבודה\n```')).toBe('#משרד\n```\n#עבודה\n```');
    expect(createTagPathRenamer('workshop', 'x')('#work```\ncode\n```shop')).toBe('#x```\ncode\n```');
  });

  test('finds tags the editor escaped with backslashes', () => {
    const text = 'a\\_b #my\\_tag/sub\\_x, \\#my\\_tag #my\\_tags';
    expect(createTagPathRenamer('my_tag', 'new')(text)).toBe('a\\_b #new/sub\\_x, \\#new #my\\_tags');
    expect(createTagPathRemover('my_tag')(text)).toBe('a\\_b ,  #my\\_tags');
    expect(createTagPathRenamer('תג_שלי', 'חדש')('#תג\\_שלי.')).toBe('#חדש.');
  });

  test('changes exactly the tags that are indexed', () => {
    const text = '#work, #work/sub). #work//sub] (#work) #work/ #/work \\#wo\\rk #workshop #work#x a#work http://a/#work\n```\n#work\n```#work {#עבודה}';
    const isWork = (tag: string) => /^#\/*work(\/|$)/.test(tag);
    const indexed = extractHashtags(text);
    expect(indexed.filter(isWork)).toHaveLength(7);
    expect(extractHashtags(createTagPathRenamer('work', 'x')(text))).toEqual(
      indexed.map((tag) => (isWork(tag) ? tag.replace(/^#\/*work/, '#x') : tag)),
    );
    expect(extractHashtags(createTagPathRemover('work')(text))).toEqual(indexed.filter((tag) => !isWork(tag)));
    expect(createTagPathRemover('work/sub')('#work//sub/x]')).toBe('#work]');
  });
});

test('adding a tag keeps closing code fences and table rows intact', () => {
  expect(appendTag('פתק קצר', 'עבודה')).toBe('פתק קצר #עבודה');
  expect(appendTag('```js\nx()\n```', 'עבודה')).toBe('```js\nx()\n```\n\n#עבודה');
  expect(appendTag('| א | ב |\n| - | - |\n| 1 | 2 |\n', 'עבודה')).toBe('| א | ב |\n| - | - |\n| 1 | 2 |\n\n#עבודה');
});

test('adding a tag keeps closing fences in quotes and math blocks intact', () => {
  expect(appendTag('> ```\n> קוד\n> ```', 'עבודה')).toBe('> ```\n> קוד\n> ```\n\n#עבודה');
  expect(appendTag('> > ~~~\n> > x\n> > ~~~\n', 'work')).toBe('> > ~~~\n> > x\n> > ~~~\n\n#work');
  expect(appendTag('$$\nx^2\n$$', 'work')).toBe('$$\nx^2\n$$\n\n#work');
  expect(appendTag('> ציטוט', 'עבודה')).toBe('> ציטוט #עבודה');
});
