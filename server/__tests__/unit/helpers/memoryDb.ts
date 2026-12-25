/** Small in-memory stand-in for the Prisma calls the note routes make. */
export function createMemoryDb(shares: Array<{ noteId: number; accountId: number; canEdit: boolean }> = []) {
  const rows: Record<string, any[]> = {
    notes: [], tag: [], tagsToNote: [], noteHistory: [], attachments: [], noteReference: [], comments: [],
  };
  let nextId = 1000;

  const related = (row: any, key: string) => {
    if (key === 'note') return rows.notes.find(note => note.id === row.noteId);
    if (key === 'tag') return rows.tag.find(tag => tag.id === row.tagId);
    return undefined;
  };
  const matches = (row: any, where: any = {}): boolean =>
    Object.entries(where).every(([key, value]: [string, any]) => {
      if (value === undefined) return true;
      if (key === 'OR') return value.some((item: any) => matches(row, item));
      if (key === 'internalShares') return shares.some(share => share.noteId === row.id && matches(share, value.some));
      if (key === 'note' || key === 'tag') {
        const target = related(row, key);
        return !!target && matches(target, value);
      }
      if (value && typeof value === 'object' && 'in' in value) return value.in.includes(row[key]);
      return row[key] === value;
    });

  const table = (name: string) => {
    const find = ({ where, orderBy }: any = {}) => {
      const found = rows[name].filter(row => matches(row, where));
      if (orderBy?.version === 'desc') found.sort((a, b) => b.version - a.version);
      return found.map(row => ({ ...row, ...(name === 'tagsToNote' && { tag: related(row, 'tag') }) }));
    };
    const insert = (data: any) => {
      const row = { id: nextId++, createdAt: new Date(), updatedAt: new Date(), ...data };
      rows[name].push(row);
      return { ...row };
    };
    const updateMany = async ({ where, data }: any) => {
      const found = rows[name].filter(row => matches(row, where));
      for (const row of found) Object.assign(row, data);
      return { count: found.length };
    };
    return {
      findMany: async (args: any) => find(args),
      findFirst: async (args: any) => find(args)[0] ?? null,
      findUnique: async (args: any) => find(args)[0] ?? null,
      create: async ({ data }: any) => insert(data),
      createMany: async ({ data }: any) => {
        for (const item of data) {
          const duplicate = name === 'tagsToNote' && rows[name].some(row => matches(row, item));
          if (!duplicate) insert(item);
        }
        return { count: data.length };
      },
      updateMany,
      update: async (args: any) => {
        if (!(await updateMany(args)).count) throw new Error('Record not found');
        return find({ where: { id: args.where.id } })[0];
      },
      deleteMany: async ({ where }: any) => {
        const before = rows[name].length;
        rows[name] = rows[name].filter(row => !matches(row, where));
        return { count: before - rows[name].length };
      },
    };
  };

  const db: any = Object.fromEntries(Object.keys(rows).map(name => [name, table(name)]));
  db.$transaction = async (run: any) => run(db);
  db.$queryRaw = async () => []; // row locks
  db.$executeRaw = async () => 0; // account locks
  return { db, rows };
}
