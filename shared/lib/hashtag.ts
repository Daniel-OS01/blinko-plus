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

/** Splits a whitespace delimited word such as "(#tag)," into its parts. */
export function splitHashtag(word: string) {
  const match = /^([(\[{]*)(#.*)$/.exec(word);
  if (!match) return null;
  const tag = trimHashtag(match[2]!);
  if (tag.length < 2) return null;
  return { before: match[1]!, tag, after: match[2]!.slice(tag.length) };
}

export function extractHashtags(input: string): string[] {
  const withoutCodeBlocks = input.replace(/```[\s\S]*?```/g, '');
  const hashtagRegex = /(?<!:\/\/)(?<=(?:^|\s)[(\[{]*)#[^\s#]+(?=\s|$)/g;
  const matches = withoutCodeBlocks.match(hashtagRegex) ?? [];
  return matches.map(trimHashtag).filter((tag) => tag.length > 1);
}
