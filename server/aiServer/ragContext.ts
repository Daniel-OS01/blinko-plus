export function buildRagContext<T extends { content: string; isRecycle: boolean; isArchived: boolean }>(matches: T[]) {
  // Only chat excludes inactive matches. Vector search has its own visibility rules.
  const notes = matches.filter(note => !note.isRecycle && !note.isArchived);
  const context = notes.length ? 'This is the note content:\n' + notes.map(note => note.content).join('\n') : '';
  return { notes, context };
}
