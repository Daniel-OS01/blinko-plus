export function createTagPathRenamer(oldPath: string, newPath: string) {
  const escapedPath = oldPath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // A slash continues the same tag path. Other non-whitespace characters belong to a different tag.
  const pattern = new RegExp(`(?<=^|\\s)#${escapedPath}(?=/|\\s|$)`, 'g');

  return (content: string) => content.replace(pattern, () => `#${newPath}`);
}

export function createTagPathRemover(path: string) {
  const escapedPath = path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // Same boundaries as the renamer: the tag and its descendants go, similar tags stay.
  const pattern = new RegExp(`(?<=^|\\s)#${escapedPath}(?=/|\\s|$)(?:/\\S*)?`, 'g');
  // A nested tag leaves its parent path behind.
  const parentPath = path.split('/').slice(0, -1).join('/');

  return (content: string) => content.replace(pattern, () => (parentPath ? `#${parentPath}` : ''));
}

// A closing code fence or a table row stops being one when text follows on its line.
export function appendTag(content: string, tag: string) {
  const lastLine = content.trimEnd().split('\n').pop()!.trim();
  const needsOwnLine = /^(`{3,}|~{3,}|\|)/.test(lastLine) || lastLine.endsWith('|');
  return needsOwnLine ? `${content.trimEnd()}\n\n#${tag}` : `${content} #${tag}`;
}
