import { helper, TagTreeNode } from '@shared/lib/helper';
import { _ } from '@shared/lib/lodash';
import { prisma } from '../prisma';

const extractHashtags = (input: string): string[] => {
  const withoutCodeBlocks = input.replace(/```[\s\S]*?```/g, '');
  const hashtagRegex = /(?<!:\/\/)(?<=\s|^)#[^\s#]+(?=\s|$)/g;
  const matches = withoutCodeBlocks.match(hashtagRegex);
  return matches ? matches : [];
};

/**
 * Makes the tags of a note match the hashtags in its content.
 * Tags belong to the note owner, so ownerId is the note's accountId, not the editor's.
 */
export async function syncNoteTags({ noteId, ownerId, content }: { noteId: number; ownerId: number | null; content: string }) {
  const tagTree = helper.buildHashTagTreeFromHashString(extractHashtags(content.replace(/\\/g, '') + ' '));
  const oldTagIds = (await prisma.tagsToNote.findMany({ where: { noteId } })).map((i) => i.tagId);
  const tagIds: number[] = [];

  const resolveTags = async (nodes: TagTreeNode[], parent: number) => {
    for (const { name, children } of nodes) {
      let tag = await prisma.tag.findFirst({ where: { name, parent, accountId: ownerId } });
      if (!tag) {
        tag = await prisma.tag.create({ data: { name, parent, accountId: ownerId } });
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
    await prisma.tagsToNote.createMany({ data: addedTagIds.map((tagId) => ({ noteId, tagId })), skipDuplicates: true });
  }

  const removedTagIds = _.difference(oldTagIds, tagIds);
  if (removedTagIds.length != 0) {
    await prisma.tagsToNote.deleteMany({ where: { noteId, tagId: { in: removedTagIds } } });
    // delete unused tags
    const usingTagIds = (await prisma.tagsToNote.findMany({ where: { tagId: { in: removedTagIds } } })).map((i) => i.tagId);
    await prisma.tag.deleteMany({ where: { id: { in: _.difference(removedTagIds, usingTagIds) }, accountId: ownerId } });
  }
}
