import { router, authProcedure, demoAuthMiddleware } from '@server/middleware';
import { z } from 'zod';
import { prisma } from '@server/prisma';
import { userCaller } from './_app';
import { tagSchema } from '@shared/lib/prismaZodType';
import { syncNoteTags } from '../lib/noteTags';
import { appendTag, createTagPathRemover, createTagPathRenamer } from '../lib/tagRename';

const getTagPath = async (tag: { name: string; parent: number }, accountId: number): Promise<string> => {
  if (tag.parent === 0) return tag.name;
  const parentTag = await prisma.tag.findFirst({ where: { id: tag.parent, accountId } });
  return parentTag ? `${await getTagPath(parentTag, accountId)}/${tag.name}` : tag.name;
};

const moveUnusedTag = async (id: number, path: string, accountId: number) => {
  const unused = await prisma.tag.findFirst({ where: { id, accountId, tagsToNote: { none: {} } } });
  const names = path.split('/').filter(Boolean);
  const name = names.pop();
  if (!unused || !name) return;

  let parent = 0;
  for (const parentName of names) {
    const where = { name: parentName, parent, accountId };
    const parentTag = await prisma.tag.findFirst({ where }) ?? await prisma.tag.create({ data: where });
    // A tag cannot move below itself.
    if (parentTag.id === id) return;
    parent = parentTag.id;
  }
  const existing = await prisma.tag.findFirst({ where: { name, parent, accountId } });
  if (!existing) await prisma.tag.update({ where: { id, accountId }, data: { name, parent } });
};

type TagLook = { path: string[]; icon: string; sortOrder: number };

const findTagByPath = async (names: string[], accountId: number) => {
  let tag: { id: number; icon: string } | null = null;
  for (const name of names) {
    tag = await prisma.tag.findFirst({ where: { name, parent: tag?.id ?? 0, accountId } });
    if (!tag) return null;
  }
  return tag;
};

/** Icon and position of a tag and its descendants, by path below that tag. */
const readTagLooks = async (id: number, accountId: number, path: string[] = []): Promise<TagLook[]> => {
  const tag = await prisma.tag.findFirst({ where: { id, accountId } });
  if (!tag) return [];
  const looks = [{ path, icon: tag.icon, sortOrder: tag.sortOrder }];
  for (const child of await prisma.tag.findMany({ where: { parent: id, accountId } })) {
    looks.push(...await readTagLooks(child.id, accountId, [...path, child.name]));
  }
  return looks;
};

export const tagRouter = router({
  list: authProcedure
    .meta({ openapi: { method: 'GET', path: '/v1/tags/list', summary: 'Get user tags', protect: true, tags: ['Tag'] } })
    .input(z.void())
    .output(z.array(tagSchema))
    .query(async function ({ ctx }) {
      const tags = await prisma.tag.findMany({
        where: {
          accountId: Number(ctx.id)
        },
        orderBy: {
          sortOrder: 'asc'
        },
        distinct: ['id']
      });
      return tags;
    }),

  fullTagNameById: authProcedure
    .input(z.object({
      id: z.number()
    }))
    .output(z.string())
    .query(async function ({ input, ctx }) {
      const { id } = input
      const tag = await prisma.tag.findFirst({ where: { id, accountId: Number(ctx.id) } })
      if (!tag) {
        throw new Error('Tag not found')
      }

      return '#' + await getTagPath(tag, Number(ctx.id));
    }),
  updateTagMany: authProcedure
    .meta({
      openapi: {
        method: 'POST', path: '/v1/tags/batch-update', summary: 'Batch update tags',
        description: 'Batch update tags and add tag to notes', protect: true, tags: ['Tag']
      }
    })
    .input(z.object({
      ids: z.array(z.number()),
      tag: z.string()
    }))
    .output(z.boolean())
    .mutation(async function ({ input, ctx }) {
      const { ids, tag } = input
      const notes = await prisma.notes.findMany({ where: { id: { in: ids }, accountId: Number(ctx.id) } })
      for (const note of notes) {
        const newContent = appendTag(note.content, tag)
        await userCaller(ctx).notes.upsert({ content: newContent, id: note.id, type: note.type })
      }
      return true
    }),
  updateTagName: authProcedure
    .meta({
      openapi: {
        method: 'POST', path: '/v1/tags/update-name', summary: 'Update tag name',
        description: 'Update tag name and update tag to notes', protect: true, tags: ['Tag']
      }
    })
    .input(z.object({
      oldName: z.string(),
      newName: z.string(),
      id: z.number()
    }))
    .output(z.boolean())
    .mutation(async function ({ input, ctx }) {
      const { id, oldName, newName } = input
      const tagToNote = await prisma.tagsToNote.findMany({ where: { tagId: id } })
      const noteIds = tagToNote.map(i => i.noteId)
      const hasTagNote = await prisma.notes.findMany({ where: { id: { in: noteIds }, accountId: Number(ctx.id) } })

      const renameTagPath = createTagPathRenamer(oldName, newName);
      if (oldName !== newName && hasTagNote.length) {
        // Saving the notes creates new rows for the new path, so icon and position are carried over.
        const accountId = Number(ctx.id);
        const newPath = newName.split('/').filter(Boolean);
        const looks: (TagLook & { existed: boolean })[] = [];
        for (const look of await readTagLooks(id, accountId)) {
          const path = [...newPath, ...look.path];
          looks.push({ ...look, path, existed: !!await findTagByPath(path, accountId) });
        }
        try {
          for (const note of hasTagNote) {
            const updatedContent = renameTagPath(note.content);
            if (updatedContent !== note.content) {
              await userCaller(ctx).notes.upsert({ content: updatedContent, id: note.id, type: note.type })
            } else {
              // An earlier rename may have saved the text and failed before moving the links.
              await syncNoteTags(note.id);
            }
          }
        } finally {
          // Also after a failed save: the notes already saved may have removed the old rows.
          for (const { path, icon, sortOrder, existed } of looks) {
            const tag = await findTagByPath(path, accountId);
            if (!tag) continue;
            // A tag that was already there keeps its own icon and position.
            const data = { ...(!tag.icon && icon && { icon }), ...(!existed && { sortOrder }) };
            if (Object.keys(data).length) await prisma.tag.updateMany({ where: { id: tag.id, accountId }, data });
          }
        }
      }

      // Saving the notes moved their links to the new path and removed the old tag if nothing uses it.
      // A tag that is still linked is part of a path in some text, so only an unused one is moved here.
      await moveUnusedTag(id, newName, Number(ctx.id))

      return true
    }),
  updateTagIcon: authProcedure
    .meta({ openapi: { method: 'POST', path: '/v1/tags/update-icon', summary: 'Update tag icon', protect: true, tags: ['Tag'] } })
    .input(z.object({
      id: z.number(),
      icon: z.string()
    }))
    .output(tagSchema)
    .mutation(async function ({ input, ctx }) {
      const { id, icon } = input
      return await prisma.tag.update({ where: { id, accountId: Number(ctx.id) }, data: { icon } })
    }),
  deleteOnlyTag: authProcedure.use(demoAuthMiddleware)
    .meta({
      openapi: {
        method: 'POST', path: '/v1/tags/delete-only-tag', summary: 'Only delete tag name',
        description: 'Only delete tag name and remove tag from notes, but not delete notes', protect: true, tags: ['Tag']
      }
    })
    .input(z.object({
      id: z.number()
    }))
    .output(z.boolean())
    .mutation(async function ({ input, ctx }) {
      const { id } = input
      const tag = await prisma.tag.findFirst({
        where: {
          id,
          accountId: Number(ctx.id)
        },
        include: { tagsToNote: true }
      })

      if (!tag) return true

      const allNotesId = tag.tagsToNote.map(i => i.noteId)

      const accountId = Number(ctx.id)
      const removeTagPath = createTagPathRemover(await getTagPath(tag, accountId))

      // The tag and its descendants. Ancestors stay in the text, so they stay linked.
      const tagIds = [tag.id]
      for (const parent of tagIds) {
        const children = await prisma.tag.findMany({ where: { parent, accountId } })
        tagIds.push(...children.map(child => child.id))
      }

      for (const noteId of allNotesId) {
        const note = await prisma.notes.findFirst({ where: { id: noteId, accountId } })
        if (!note) continue

        await prisma.notes.update({
          where: { id: note.id },
          data: { content: removeTagPath(note.content).trim() }
        })

        await prisma.tagsToNote.deleteMany({ 
          where: { 
            noteId: note.id,
            tagId: {
              in: tagIds
            }
          } 
        })

        for (const tagId of tagIds) {
          const tagExists = await prisma.tag.findFirst({
            where: { id: tagId }
          });
          
          if (tagExists) {
            const tagUsageCount = await prisma.tagsToNote.count({
              where: { tagId }
            });

            if (tagUsageCount === 0) {
              await prisma.tag.delete({ where: { id: tagId } });
            }
          }
        }
      }
      return true
    }),
  deleteTagWithAllNote: authProcedure.use(demoAuthMiddleware)
    .meta({
      openapi: {
        method: 'POST', path: '/v1/tags/delete-tag-with-notes', summary: 'Delete tag and delete notes',
        description: 'Delete tag and delete notes', protect: true, tags: ['Tag']
      }
    })
    .input(z.object({
      id: z.number()
    }))
    .output(z.boolean())
    .mutation(async function ({ input, ctx }) {
      const { id } = input
      const tag = await prisma.tag.findFirst({ where: { id, accountId: Number(ctx.id) }, include: { tagsToNote: true } })
      const allNotesId = tag?.tagsToNote.map(i => i.noteId) ?? []
      await userCaller(ctx).notes.trashMany({ ids: allNotesId })
      await userCaller(ctx).tags.deleteOnlyTag({ id })
      return true
    }),
  updateTagOrder: authProcedure
    .input(z.object({
      id: z.number(),
      sortOrder: z.number()
    }))
    .mutation(async function ({ input, ctx }) {
      const { id, sortOrder } = input
      return await prisma.tag.update({
        where: { id, accountId: Number(ctx.id) },
        data: { sortOrder }
      })
    }),
})
