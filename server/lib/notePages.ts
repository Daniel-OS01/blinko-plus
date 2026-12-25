import { prisma } from '../prisma';

/** Walks the matching notes in id order, holding one page in memory; yields small batches. */
export async function* noteBatches(where: any, maxId: number, batchSize: number, pageSize = 200) {
  let lastId = 0;
  while (true) {
    const page = await prisma.notes.findMany({
      include: { attachments: true },
      where: { AND: [where, { id: { gt: lastId, lte: maxId } }] },
      orderBy: { id: 'asc' },
      take: pageSize
    });
    if (page.length === 0) return;
    lastId = page[page.length - 1]!.id;
    for (let i = 0; i < page.length; i += batchSize) yield page.slice(i, i + batchSize);
  }
}
