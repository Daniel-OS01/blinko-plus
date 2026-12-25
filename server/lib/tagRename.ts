import { replaceInHashtags } from '@shared/lib/hashtag';

// Matches the path at the start of an indexed tag. A slash continues the same tag path, other
// characters belong to a different tag. Empty segments are skipped, as they are when indexing.
const tagPathPattern = (path: string, rest = '') => {
  const segments = path.split('/').filter(Boolean).map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return new RegExp(`^#/*${segments.join('/+')}(?=/|$)${rest}`);
};

export function createTagPathRenamer(oldPath: string, newPath: string) {
  const pattern = tagPathPattern(oldPath);
  return (content: string) => replaceInHashtags(content, pattern, `#${newPath}`);
}

export function createTagPathRemover(path: string) {
  // The tag and its descendants go, similar tags stay.
  const pattern = tagPathPattern(path, '.*');
  // A nested tag leaves its parent path behind.
  const parentPath = path.split('/').slice(0, -1).join('/');
  return (content: string) => replaceInHashtags(content, pattern, parentPath ? `#${parentPath}` : '');
}

// A closing code fence, a closing math fence or a table row stops being one when text follows on its line.
export function appendTag(content: string, tag: string) {
  const lastLine = content.trimEnd().split('\n').pop()!.replace(/^[\s>]+/, '');
  const needsOwnLine = /^(`{3,}|~{3,}|\|)/.test(lastLine) || /(\||\$\$)$/.test(lastLine);
  return needsOwnLine ? `${content.trimEnd()}\n\n#${tag}` : `${content} #${tag}`;
}
