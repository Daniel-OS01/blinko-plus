import type { Prisma } from '@prisma/client';

/** Notes anyone may read without a password. Trashed and expired shares are not public. */
export const publicNoteWhere = (now = new Date()) =>
  ({
    isShare: true,
    isRecycle: false,
    sharePassword: '',
    OR: [{ shareExpiryDate: { gt: now } }, { shareExpiryDate: null }],
  }) satisfies Prisma.notesWhereInput;
