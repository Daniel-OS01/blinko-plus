import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { extractHashtags, splitHashtag } from '../../../../shared/lib/hashtag';

const cases: [string, string[]][] = [
  ['#עבודה, אחרי', ['#עבודה']],
  ['#עבודה. אחרי', ['#עבודה']],
  ['(#עבודה)', ['#עבודה']],
  ['#עבודה!', ['#עבודה']],
  ['#עבודה:', ['#עבודה']],
  ['(ראו #עבודה).', ['#עבודה']],
  ['#צה"ל, #צה״ל.', ['#צה"ל', '#צה״ל']],
  ["#ג' #צ׳ #שָׁלוֹם", ["#ג'", '#צ׳', '#שָׁלוֹם']],
  ['#דו-צדדי #בית־ספר', ['#דו-צדדי', '#בית־ספר']],
  ['#a/b, #work/בית.', ['#a/b', '#work/בית']],
  ['#🔥 #2024, #v1.2.', ['#🔥', '#2024', '#v1.2']],
  ['#f(x) #C++', ['#f(x)', '#C++']],
  ['C# and F#, then #C#', []],
  ['https://a.test/page#frag http://a.test/#frag [x](#anchor)', []],
  ['# Heading\n## Sub', []],
  ['color: #fff;', ['#fff']],
  ['#. #, ()', []],
  ['```\n#code\n```', []],
  ['#my\\_tag \\#תג\\_שלי.', ['#my_tag', '#תג_שלי']],
];

describe('hashtag parsing', () => {
  test.each(cases)('%s', (input, tags) => {
    expect(extractHashtags(input)).toEqual(tags);
  });

  test('rendering keeps the punctuation outside the tag', () => {
    expect(splitHashtag('(#עבודה),')).toEqual({ before: '(', tag: '#עבודה', after: '),' });
    expect(splitHashtag('word#x')).toBeNull();
  });

  test('saving notes and rendering use the shared parser', () => {
    const root = new URL('../../../../', import.meta.url);
    const source = (path: string) => readFileSync(new URL(path, root), 'utf8');
    expect(source('server/routerTrpc/note.ts')).toContain("from '@shared/lib/hashtag'");
    expect(source('app/src/components/Common/MarkdownRender/index.tsx')).toContain('splitHashtag(');
  });
});
