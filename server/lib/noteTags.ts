import { helper, TagTreeNode } from '@shared/lib/helper';
import { extractHashtags } from '@shared/lib/hashtag';
import { _ } from '@shared/lib/lodash';
import { Prisma } from '@prisma/client';
import { prisma } from '../prisma';

/** Holds the note until the transaction ends, so a read followed by a write cannot miss another save. */
export const lockNote = (tx: Prisma.TransactionClient, noteId: number) =>
  tx.$queryRaw`SELECT id FROM notes WHERE id = ${noteId} FOR UPDATE`;

/** Notes of one account share its tags. Without this, one save can delete or duplicate a tag another is linking. */
const lockTags = (tx: Prisma.TransactionClient, ownerId: number | null) =>
  tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('blinko-tags'), ${ownerId ?? 0}::int)`;

/**
 * Makes the tags of a note match the hashtags in its content.
 * Tags belong to the note owner, not to the editor. The note is locked and read here,
 * so of two overlapping saves the last sync always sees the content that was kept.
 */
export async function syncNoteTags(noteId: number) {
  await prisma.$transaction(async (tx) => {
    await lockNote(tx, noteId);
    const note = await tx.notes.findUnique({ where: { id: noteId }, select: { content: true, accountId: true } });
    if (!note) return;
    await lockTags(tx, note.accountId);
    await syncTags(tx, noteId, note.accountId, note.content);
  }, { maxWait: 10_000, timeout: 20_000 });
}

async function syncTags(tx: Prisma.TransactionClient, noteId: number, ownerId: number | null, content: string) {
  const tagTree = helper.buildHashTagTreeFromHashString(extractHashtags(content));
  const oldTagIds = (await tx.tagsToNote.findMany({ where: { noteId } })).map((i) => i.tagId);
  const tagIds: number[] = [];

  const resolveTags = async (nodes: TagTreeNode[], parent: number) => {
    for (const { name, children } of nodes) {
      let tag = await tx.tag.findFirst({ where: { name, parent, accountId: ownerId } });
      if (!tag) {
        tag = await tx.tag.create({ data: { name, parent, accountId: ownerId } });
      }
      tagIds.push(tag.id);
      if (children) {
        await resolveTags(children, tag.id);
      }
    }
  };
  await resolveTags(tagTree, 0);

  const addedTagIds = _.difference(tagIds, oldTagIds);
  if (addedTagIds.length != 0) {
    await tx.tagsToNote.createMany({ data: addedTagIds.map((tagId) => ({ noteId, tagId })), skipDuplicates: true });
  }

  const removedTagIds = _.difference(oldTagIds, tagIds);
  if (removedTagIds.length != 0) {
    await tx.tagsToNote.deleteMany({ where: { noteId, tagId: { in: removedTagIds } } });
    // delete unused tags
    const usingTagIds = (await tx.tagsToNote.findMany({ where: { tagId: { in: removedTagIds } } })).map((i) => i.tagId);
    await tx.tag.deleteMany({ where: { id: { in: _.difference(removedTagIds, usingTagIds) }, accountId: ownerId } });
  }
}
