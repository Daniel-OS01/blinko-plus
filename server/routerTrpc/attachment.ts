import { router, authProcedure } from '../middleware';
import { z } from 'zod';
import { prisma } from '../prisma';
import { Prisma, type attachments } from '@prisma/client';
import path from 'path';
import { FileService } from '../lib/files';
import { recordNoteHistory } from '../lib/noteHistory';
import { lockNote } from '../lib/noteTags';
import { remapFileLinks } from '../lib/restoreNote';
import { isFolderPlaceholder, isInFolder, renameFileInUrl, renameFolderInUrl, renameFolderPrefix } from '../lib/attachmentFolder';

export interface AttachmentResult {
  id: number | null;
  path: string;
  name: string;
  size: string | null;
  type: string | null;
  isShare: boolean;
  sharePassword: string;
  noteId: number | null;
  sortOrder: number;
  createdAt: Date | null;
  updatedAt: Date | null;
  isFolder: boolean;
  folderName: string | null;
}

const mapAttachmentResult = (item: any): AttachmentResult => ({
  id: item.id,
  path: item.path,
  name: item.name,
  size: item.size?.toString() || null,
  type: item.type,
  isShare: item.isShare,
  sharePassword: item.sharePassword,
  noteId: item.noteId,
  sortOrder: item.sortOrder,
  createdAt: item.createdAt ? new Date(item.createdAt) : null,
  updatedAt: item.updatedAt ? new Date(item.updatedAt) : null,
  isFolder: item.is_folder,
  folderName: item.folder_name
});

type Relocation = {
  attachment: { id: number; path: string; type: string };
  data: { path: string; name?: string; perfixPath?: string; depth?: number };
};

/**
 * The user's rows in a folder: files of their notes, folder placeholders and
 * uploads not attached to a note. Their uploads inside another account's note
 * are left alone.
 */
async function findFolderAttachments(accountId: number, folder: string) {
  const candidates = await prisma.attachments.findMany({
    where: {
      OR: [
        { note: { accountId } },
        { accountId, noteId: null }
      ],
      perfixPath: { startsWith: folder }
    }
  });
  return candidates.filter(item => isInFolder(item.perfixPath, folder));
}

/** Point the links in the account's notes at the new paths, keeping the replaced text in the note history. */
async function updateFileLinks(tx: Prisma.TransactionClient, accountId: number, moves: Map<string, string>) {
  if (!moves.size) return;
  const notes = await tx.notes.findMany({
    where: { accountId, OR: [{ content: { contains: '/api/file/' } }, { content: { contains: '/api/s3file/' } }] },
    select: { id: true, content: true },
    orderBy: { id: 'asc' }
  });
  for (const { id, content } of notes) {
    if (remapFileLinks(content, moves) === content) continue;
    // Read again under the lock, so a save that just finished is not overwritten.
    await lockNote(tx, id);
    const note = await tx.notes.findUnique({ where: { id } });
    if (!note) continue;
    const updated = remapFileLinks(note.content, moves);
    if (updated === note.content) continue;
    await recordNoteHistory(tx, note, accountId);
    // The user did not edit the note, so it keeps its place in lists sorted by update time.
    await tx.notes.update({ where: { id }, data: { content: updated, updatedAt: note.updatedAt } });
  }
}

let lastRelocation: Promise<unknown> = Promise.resolve();

/** One relocation at a time, so none acts on a target check another one has outdated. */
function relocateAttachments(...args: Parameters<typeof relocate>) {
  const result = lastRelocation.then(() => relocate(...args));
  lastRelocation = result.catch(() => {});
  return result;
}

/**
 * Move the files, then update all rows and the links to them in one transaction.
 * If anything fails, the files already moved go back, so storage and database keep agreeing.
 */
async function relocate(
  accountId: number,
  relocations: Relocation[],
  moveFile: (from: string, to: string) => Promise<void> = (from, to) => FileService.moveFile(from, to)
) {
  const moves = new Map<string, string>();
  for (const { attachment, data } of relocations) {
    if (attachment.path !== data.path && !isFolderPlaceholder(attachment)) {
      moves.set(attachment.path, data.path);
    }
  }

  // Refuse targets taken in the database before touching storage, which refuses existing files itself.
  const targets = [...new Set(moves.values())];
  const occupied = targets.length < moves.size ||
    (targets.length > 0 && (await prisma.attachments.findMany({ where: { path: { in: targets } } })).length > 0);
  if (occupied) {
    throw new Error('A file with the same name already exists in the target folder');
  }

  const moved: [string, string][] = [];
  try {
    for (const [from, to] of moves) {
      await moveFile(from, to);
      moved.push([from, to]);
    }
    return await prisma.$transaction(async (tx) => {
      // Notes are locked before attachments, in the same order as when a note is saved.
      await updateFileLinks(tx, accountId, moves);
      const updated: attachments[] = [];
      for (const { attachment, data } of relocations) {
        updated.push(await tx.attachments.update({ where: { id: attachment.id }, data }));
      }
      return updated;
    }, { maxWait: 10_000, timeout: 60_000 });
  } catch (error) {
    for (const [from, to] of moved.reverse()) {
      try {
        await moveFile(to, from);
      } catch (undoError) {
        console.error(`Failed to move ${to} back to ${from}:`, undoError);
      }
    }
    throw error;
  }
}

export const attachmentsRouter = router({
  createFolder: authProcedure
    .input(z.object({
      folderName: z.string(),
      parentFolder: z.string().optional()
    }))
    .mutation(async ({ input, ctx }) => {
      const { folderName, parentFolder } = input;
      
      // Build the folder path
      const folderPath = parentFolder 
        ? `${parentFolder.split('/').join(',')},${folderName}`
        : folderName;
      
      // Create a placeholder attachment record for the folder
      const placeholder = await prisma.attachments.create({
        data: {
          path: `/api/file/${parentFolder ? `${parentFolder}/` : ''}${folderName}/.folder`,
          name: '.folder',
          size: 0,
          type: 'folder',
          perfixPath: folderPath,
          accountId: Number(ctx.id),
          isShare: false,
          sharePassword: '',
          sortOrder: 0
        }
      });
      
      return {
        success: true,
        folderName,
        folderPath
      };
    }),
  
  list: authProcedure
    .input(z.object({
      page: z.number().default(1),
      size: z.number().default(10),
      searchText: z.string().default('').optional(),
      folder: z.string().optional()
    }))
    .query(async function ({ input, ctx }) {
      const { page, size, searchText, folder } = input;
      const skip = (page - 1) * size;

      if (searchText) {
        const attachments = await prisma.attachments.findMany({
          where: {
            OR: [
              {
                note: {
                  accountId: Number(ctx.id)
                }
              },
              {
                accountId: Number(ctx.id)
              }
            ],
            AND: {
              OR: [
                { name: { contains: searchText, mode: 'insensitive' } },
                { path: { contains: searchText, mode: 'insensitive' } }
              ]
            }
          },
          orderBy: [
            { sortOrder: 'asc' },
            { updatedAt: 'desc' }
          ],
          take: size,
          skip: skip
        });

        return attachments.map(item => ({
          id: item.id,
          path: item.path,
          name: item.name,
          size: item.size?.toString() || null,
          type: item.type,
          isShare: item.isShare,
          sharePassword: item.sharePassword,
          noteId: item.noteId,
          sortOrder: item.sortOrder,
          createdAt: item.createdAt,
          updatedAt: item.updatedAt,
          isFolder: false,
          folderName: null
        }));
      }

      if (folder) {
        const folderPath = folder.split('/').join(',');

        const rawQuery = Prisma.sql`
          WITH combined_items AS (
            SELECT DISTINCT ON (folder_name)
              NULL as id,
              CASE 
                WHEN path LIKE '/api/s3file/%' THEN '/api/s3file/'
                ELSE '/api/file/'
              END || split_part("perfixPath", ',', array_length(string_to_array(${folderPath}, ','), 1) + 1) as path,
              split_part("perfixPath", ',', array_length(string_to_array(${folderPath}, ','), 1) + 1) as name,
              NULL::decimal as size,
              NULL as type,
              false as "isShare",
              '' as "sharePassword",
              NULL as "noteId",
              0 as "sortOrder",
              NULL as "createdAt",
              NULL as "updatedAt",
              true as is_folder,
              split_part("perfixPath", ',', array_length(string_to_array(${folderPath}, ','), 1) + 1) as folder_name
            FROM attachments
            WHERE ("noteId" IN (
              SELECT id FROM notes WHERE "accountId" = ${Number(ctx.id)}
            ) OR "accountId" = ${Number(ctx.id)})
              AND "perfixPath" LIKE ${`${folderPath},%`}
              AND array_length(string_to_array("perfixPath", ','), 1) > array_length(string_to_array(${folderPath}, ','), 1)
            
            UNION ALL
            
            SELECT 
              id,
              path,
              name,
              size,
              type,
              "isShare",
              "sharePassword",
              "noteId",
              "sortOrder",
              "createdAt",
              "updatedAt",
              false as is_folder,
              NULL as folder_name
            FROM attachments
            WHERE ("noteId" IN (
              SELECT id FROM notes WHERE "accountId" = ${Number(ctx.id)}
            ) OR "accountId" = ${Number(ctx.id)})
              AND "perfixPath" = ${folderPath}
          )
          SELECT *
          FROM combined_items
          ORDER BY is_folder DESC, "sortOrder" ASC, "updatedAt" DESC NULLS LAST
          LIMIT ${size}
          OFFSET ${skip};
        `;

        const results = await prisma.$queryRaw<any[]>(rawQuery);
        return results.map(mapAttachmentResult);
      }

      const rawQuery = Prisma.sql`
        WITH combined_items AS (
          SELECT DISTINCT ON (folder_name)
            NULL as id,
            CASE 
              WHEN path LIKE '/api/s3file/%' THEN '/api/s3file/'
              ELSE '/api/file/'
            END || split_part("perfixPath", ',', 1) as path,
            split_part("perfixPath", ',', 1) as name,
            NULL::decimal as size,
            NULL as type,
            false as "isShare",
            '' as "sharePassword",
            NULL as "noteId",
            0 as "sortOrder",
            NULL as "createdAt",
            NULL as "updatedAt",
            true as is_folder,
            split_part("perfixPath", ',', 1) as folder_name
          FROM attachments
          WHERE ("noteId" IN (
            SELECT id FROM notes WHERE "accountId" = ${Number(ctx.id)}
          ) OR "accountId" = ${Number(ctx.id)})
            AND "perfixPath" != ''
            AND LOWER("perfixPath") LIKE ${`%${searchText?.toLowerCase() || ''}%`}
          
          UNION ALL
          
          SELECT 
            id,
            path,
            name,
            size,
            type,
            "isShare",
            "sharePassword",
            "noteId",
            "sortOrder",
            "createdAt",
            "updatedAt",
            false as is_folder,
            NULL as folder_name
          FROM attachments
          WHERE ("noteId" IN (
            SELECT id FROM notes WHERE "accountId" = ${Number(ctx.id)}
          ) OR "accountId" = ${Number(ctx.id)})
            AND depth = 0
            AND LOWER(path) LIKE ${`%${searchText?.toLowerCase() || ''}%`}
        )
        SELECT *
        FROM combined_items
        ORDER BY is_folder DESC, "sortOrder" ASC, "updatedAt" DESC NULLS LAST
        LIMIT ${size}
        OFFSET ${skip};
      `;

      const results = await prisma.$queryRaw<any[]>(rawQuery);
      return results.map(mapAttachmentResult);
    }),

  rename: authProcedure
    .input(z.object({
      id: z.number().optional(),
      newName: z.string(),
      isFolder: z.boolean().optional(),
      oldFolderPath: z.string().optional(),
    }))
    .mutation(async ({ input, ctx }) => {
      const { id, newName, isFolder, oldFolderPath } = input;

      if (!(isFolder && oldFolderPath)) {
        if (newName.includes('/') || newName.includes('\\')) {
          throw new Error('File names cannot contain path separators');
        }
        if (['', '.', '..'].includes(newName.trim())) {
          throw new Error('Invalid file name');
        }
      }

      if (isFolder && oldFolderPath) {
        if (newName.split(',').some(part => !part.trim() || part === '.' || part === '..' || /[/\\]/.test(part))) {
          throw new Error('Invalid folder name');
        }

        const attachments = await findFolderAttachments(Number(ctx.id), oldFolderPath);

        try {
          await relocateAttachments(Number(ctx.id), attachments.map(attachment => {
            const perfixPath = renameFolderPrefix(attachment.perfixPath!, oldFolderPath, newName);
            return {
              attachment,
              data: {
                perfixPath,
                path: renameFolderInUrl(attachment.path, oldFolderPath, newName),
                depth: perfixPath.split(',').length
              }
            };
          }));
          return { success: true };
        } catch (error) {
          throw new Error(`Failed to rename folder: ${error.message}`);
        }
      }

      // Prisma ignores an undefined id and would pick an arbitrary file.
      if (id === undefined) {
        throw new Error('Attachment not found');
      }

      const attachment = await prisma.attachments.findFirst({
        where: {
          id,
          note: {
            accountId: Number(ctx.id)
          }
        }
      });

      if (!attachment) {
        throw new Error('Attachment not found');
      }

      try {
        const [renamed] = await relocateAttachments(
          Number(ctx.id),
          [{ attachment, data: { name: newName, path: renameFileInUrl(attachment.path, newName) } }],
          (from, to) => FileService.renameFile(from, path.posix.basename(to))
        );
        return renamed;
      } catch (error) {
        throw new Error(`Failed to rename file: ${error.message}`);
      }
    }),

  move: authProcedure
    .input(z.object({
      sourceIds: z.array(z.number()),
      targetFolder: z.string(),
    }))
    .mutation(async ({ input, ctx }) => {
      const { sourceIds, targetFolder } = input;

      const attachments = await prisma.attachments.findMany({
        where: {
          id: { in: sourceIds },
          note: {
            accountId: Number(ctx.id)
          }
        }
      });

      if (attachments.length === 0) {
        throw new Error('Attachments not found');
      }

      try {
        await relocateAttachments(Number(ctx.id), attachments.map(attachment => {
          const baseUrl = attachment.path.startsWith('/api/s3file/') ? '/api/s3file/' : '/api/file/';
          return {
            attachment,
            data: {
              perfixPath: targetFolder,
              depth: targetFolder ? targetFolder.split(',').length : 0,
              path: targetFolder
                ? `${baseUrl}${targetFolder.split(',').join('/')}/${attachment.name}`
                : `${baseUrl}${attachment.name}`
            }
          };
        }));

        return {
          success: true,
          message: 'Files moved successfully'
        };
      } catch (error) {
        console.error('Move file error:', error);
        throw new Error(`Failed to move files: ${error.message}`);
      }
    }),

  delete: authProcedure
    .input(z.object({
      id: z.union([z.number(),z.null()]).optional(),
      isFolder: z.boolean().optional(),
      folderPath: z.string().optional(),
    }))
    .mutation(async ({ input, ctx }) => {
      const { id, isFolder, folderPath } = input;

      if (isFolder && folderPath) {
        const attachments = await findFolderAttachments(Number(ctx.id), folderPath);

        if (attachments.length === 0) {
          return { success: true, message: 'Folder deleted successfully' };
        }

        try {
          for (const attachment of attachments) {
            if (!isFolderPlaceholder(attachment)) {
              await FileService.deleteFile(attachment.path);
            }
          }
          // Placeholders go last, so a failed delete keeps the folder visible.
          await prisma.attachments.deleteMany({
            where: { id: { in: attachments.filter(isFolderPlaceholder).map(item => item.id) } }
          });
          return { success: true, message: 'Folder and its contents deleted successfully' };
        } catch (error) {
          throw new Error(`Failed to delete folder: ${error.message}`);
        }
      }

      // Prisma ignores an undefined id and would pick an arbitrary file.
      if (id == null) {
        throw new Error('Attachment not found or you do not have permission to delete it');
      }

      const attachment = await prisma.attachments.findFirst({
        where: {
          id,
          OR: [
            {
              note: {
                accountId: Number(ctx.id)
              }
            },
            {
              accountId: Number(ctx.id)
            }
          ]
        }
      });

      if (!attachment) {
        throw new Error('Attachment not found or you do not have permission to delete it');
      }

      try {
        if (isFolderPlaceholder(attachment)) {
          await prisma.attachments.delete({ where: { id: attachment.id } });
        } else {
          await FileService.deleteFile(attachment.path);
        }
        return {
          success: true,
          message: 'File deleted successfully'
        };
      } catch (error) {
        throw new Error(`Failed to delete file: ${error.message}`);
      }
    }),
    deleteMany: authProcedure
    .input(z.object({
      ids: z.array(z.number()),
    }))
    .mutation(async ({ input, ctx }) => {
      const { ids } = input;
      // Security fix: Only allow deleting attachments owned by the user
      const attachments = await prisma.attachments.findMany({
        where: {
          id: { in: ids },
          OR: [
            {
              note: {
                accountId: Number(ctx.id)
              }
            },
            {
              accountId: Number(ctx.id)
            }
          ]
        }
      });

      // Delete each file from storage (FileService.deleteFile also removes the DB record)
      for (const attachment of attachments) {
        try {
          await FileService.deleteFile(attachment.path);
        } catch (error) {
          console.error(`Failed to delete file ${attachment.path}:`, error);
        }
      }

      return { success: true, message: 'Files deleted successfully' };
    }),
});
