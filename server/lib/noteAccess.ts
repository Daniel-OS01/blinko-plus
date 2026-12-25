import type { Prisma } from '@prisma/client';

/** Notes an account may read: its own and those shared with it internally. */
export const visibleNoteWhere = (accountId: number) =>
  ({
    OR: [{ accountId }, { internalShares: { some: { accountId } } }],
  }) satisfies Prisma.notesWhereInput;
