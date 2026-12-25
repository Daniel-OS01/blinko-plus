import { TRPCError } from "@trpc/server";
import { prisma } from "../prisma";
import { canReadFile } from "./fileAccessPolicy";
import { FileService } from "./files";

/**
 * Applies the file route rules to a client supplied import path before any
 * storage access. Returns whether the caller may also delete the file, which
 * mirrors the delete route: a file merely shared with the caller can be
 * imported, but stays with its owner.
 */
export async function authorizeImportFile(
  filePath: string,
  user: { id?: unknown; role?: string },
): Promise<{ canDelete: boolean }> {
  try {
    FileService.extractAndValidatePath(filePath);
  } catch {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Invalid file path" });
  }
  const isAdmin = user.role === "superadmin";
  // Backups are not always registered as attachments; only admins may use them.
  if (filePath.endsWith(".bko") && isAdmin) return { canDelete: true };

  const id = Number(user.id);
  const file = await prisma.attachments.findFirst({
    where: { path: filePath },
    include: {
      note: {
        select: {
          accountId: true, isShare: true, isRecycle: true,
          sharePassword: true, shareExpiryDate: true,
          shareMaxView: true, shareViewCount: true,
          internalShares: {
            where: { accountId: id || -1 },
            select: { accountId: true },
          },
        },
      },
    },
  });
  // Same answer for a missing file and someone else's file.
  if (!file || !canReadFile(file, user))
    throw new TRPCError({ code: "FORBIDDEN", message: "File not accessible" });
  return {
    canDelete:
      isAdmin || file.accountId === id || file.note?.accountId === id,
  };
}
