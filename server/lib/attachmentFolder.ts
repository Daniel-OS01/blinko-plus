// Folder paths are comma separated in `perfixPath` ("work,sub") and slash
// separated in `path` ("/api/file/work/sub/a.png", or "/api/s3file/...").

/** True for the folder itself and its descendants, never for "workshop" when the folder is "work". */
export function isInFolder(perfixPath: string | null | undefined, folder: string): boolean {
  return perfixPath === folder || !!perfixPath?.startsWith(`${folder},`);
}

/** Replace only the leading folder of a `perfixPath`. */
export function renameFolderPrefix(perfixPath: string, oldFolder: string, newFolder: string): string {
  return isInFolder(perfixPath, oldFolder) ? newFolder + perfixPath.slice(oldFolder.length) : perfixPath;
}

/** Replace only the leading folder of a local or S3 file URL. */
export function renameFolderInUrl(url: string, oldFolder: string, newFolder: string): string {
  const baseUrl = url.startsWith('/api/s3file/') ? '/api/s3file/' : '/api/file/';
  const oldStart = `${baseUrl}${oldFolder.split(',').join('/')}/`;
  if (!url.startsWith(oldStart)) return url;
  return `${baseUrl}${newFolder.split(',').join('/')}/${url.slice(oldStart.length)}`;
}

/** Replace only the last segment of a file URL. */
export function renameFileInUrl(url: string, newName: string): string {
  return url.slice(0, url.lastIndexOf('/') + 1) + newName;
}

/** `createFolder` stores a row that has no file in storage. */
export function isFolderPlaceholder(attachment: { path: string; type: string }): boolean {
  return attachment.type === 'folder' && attachment.path.endsWith('/.folder');
}
