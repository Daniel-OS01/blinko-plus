// Sentence punctuation that may follow a tag without being part of its name.
// Quotes and geresh stay: they can be part of a Hebrew name.
const trailing = /[.,;:!?…)\]}]$/;
const openers: Record<string, string> = { ')': '(', ']': '[', '}': '{' };

/** Removes trailing punctuation, keeping brackets that are paired inside the tag: #f(x). */
export function trimHashtag(tag: string): string {
  while (trailing.test(tag)) {
    const last = tag.slice(-1);
    const open = openers[last];
    if (open && tag.split(open).length >= tag.split(last).length) break;
    tag = tag.slice(0, -1);
  }
  return tag;
}

/**
 * Splits a whitespace delimited word such as "#tag," into the tag and what follows it.
 * A tag starts the word: "(#fff)", "[#123](url)" and "{#anchor}" are colours, links and heading ids.
 */
export function splitHashtag(word: string) {
  if (!/^#[^#]+$/.test(word)) return null;
  const tag = trimHashtag(word);
  if (tag.length < 2) return null;
  return { tag, after: word.slice(tag.length) };
}

interface IndexedText {
  text: string;
  /** Position of each character of `text` in the original input. */
  at: number[];
}

function cut({ text, at }: IndexedText, pattern: RegExp): IndexedText {
  const kept: number[] = [];
  let from = 0;
  for (const match of text.matchAll(pattern)) {
    while (from < match.index!) kept.push(at[from++]!);
    from += match[0].length;
  }
  while (from < text.length) kept.push(at[from++]!);
  return { text: text.replace(pattern, ''), at: kept };
}

/** Finds the tags of a note. Backslashes (markdown escapes) and fenced code are not part of the indexed text. */
function findHashtags(input: string) {
  const unescaped = cut({ text: input, at: Array.from({ length: input.length }, (_, i) => i) }, /\\/g);
  const { text, at } = cut(unescaped, /```[\s\S]*?```/g);
  const hashtagRegex = /(?<!:\/\/)(?<=^|\s)#[^\s#]+(?=\s|$)/g;
  const tags = [...text.matchAll(hashtagRegex)]
    .map((match) => ({ tag: trimHashtag(match[0]), index: match.index! }))
    .filter(({ tag }) => tag.length > 1);
  return { tags, at };
}

export function extractHashtags(input: string): string[] {
  return findHashtags(input).tags.map(({ tag }) => tag);
}

/**
 * Replaces the start of every tag extractHashtags finds in the input, where `pattern` matches it.
 * `pattern` must be anchored with ^ and sees the tag as it is indexed. All other text is kept as written.
 */
export function replaceInHashtags(input: string, pattern: RegExp, replacement: string): string {
  const { tags, at } = findHashtags(input);
  let output = '';
  let copied = 0;
  for (const { tag, index } of tags) {
    const length = pattern.exec(tag)?.[0].length;
    if (!length) continue;
    const before = input.slice(copied, at[index]!);
    // An escaped tag that disappears takes the backslash before "#" with it.
    output += (replacement ? before : before.replace(/\\+$/, '')) + replacement;
    for (let i = index + 1; i < index + length; i++) {
      // Escapes go with the replaced name, fenced code in the middle of it stays.
      const gap = input.slice(at[i - 1]! + 1, at[i]!);
      if (gap.includes('`')) output += gap;
    }
    copied = at[index + length - 1]! + 1;
  }
  return output + input.slice(copied);
}
