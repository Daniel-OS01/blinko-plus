import { beforeEach, expect, mock, test } from "bun:test";

const createdAt = new Date(1);
const notes = [
  { id: 10, accountId: 1, createdAt },
  { id: 20, accountId: 2, createdAt },
];
const files = [
  { id: 1, accountId: 1, noteId: 10, path: "/api/file/own.pdf" },
  { id: 2, accountId: null, noteId: 10, path: "/api/file/legacy.pdf" },
  { id: 3, accountId: 2, noteId: 20, path: "/api/file/foreign.pdf" },
];
const matches = (row: any, where: any): boolean =>
  Object.entries(where).every(([key, value]: [string, any]) => {
    if (key === "OR") return value.some((item: any) => matches(row, item));
    if (key === "note") {
      const note = notes.find((item) => item.id === row.noteId);
      return !!note && matches(note, value);
    }
    return row[key] === value;
  });
const find = (rows: any[]) => async ({ where }: any) =>
  rows.find((row) => matches(row, where)) ?? null;
mock.module("../../prisma", () => ({
  prisma: {
    notes: { findFirst: find(notes), findUnique: find(notes) },
    attachments: { findFirst: find(files) },
  },
}));
const service = {
  embeddingUpsert: mock(async (_input: any) => ({ ok: true })),
  embeddingInsertAttachments: mock(async (_input: any) => ({ ok: true })),
  embeddingDelete: mock(async (_input: any) => ({ ok: true })),
  rebuildEmbeddingIndex: mock(async function* (_input: any) {
    yield { type: "success" };
  }),
};
mock.module("../../aiServer", () => ({ AiService: service }));
mock.module("../../aiServer/aiModelFactory", () => ({ AiModelFactory: {} }));
mock.module("../../jobs/rebuildEmbeddingJob", () => ({
  RebuildEmbeddingJob: { GetProgress: async () => null },
}));
mock.module("../../lib/helper", () => ({ getAllPathTags: () => [] }));
mock.module("../../lib/proxy", () => ({ fetchWithProxy: () => {} }));

const { aiRouter } = await import("../../routerTrpc/ai");
const caller = (id: number, role = "user") =>
  aiRouter.createCaller({
    id: String(id), sub: String(id), name: `user-${id}`, role,
  } as any);
const forbidden = { code: "FORBIDDEN" };
beforeEach(() => {
  for (const fn of Object.values(service)) fn.mockClear();
});

test("embeddingUpsert only indexes the caller's own note", async () => {
  const input = { id: 10, content: "text", type: "update" as const };
  await expect(caller(2).embeddingUpsert(input)).rejects.toMatchObject(forbidden);
  await expect(
    caller(1).embeddingUpsert({ ...input, id: 99 }),
  ).rejects.toMatchObject(forbidden);
  expect(service.embeddingUpsert).not.toHaveBeenCalled();
  expect(await caller(1).embeddingUpsert(input)).toEqual({ ok: true });
  expect(service.embeddingUpsert).toHaveBeenCalledWith({
    ...input, createTime: createdAt,
  });
});

test.each([
  ["foreign note", 20, "/api/file/own.pdf"],
  ["foreign file", 10, "/api/file/foreign.pdf"],
  ["unregistered file", 10, "/api/file/unknown.pdf"],
])("embeddingInsertAttachments rejects a %s", async (_name, id, filePath) => {
  await expect(
    caller(1).embeddingInsertAttachments({ id, filePath }),
  ).rejects.toMatchObject(forbidden);
  expect(service.embeddingInsertAttachments).not.toHaveBeenCalled();
});

test.each(["/api/file/own.pdf", "/api/file/legacy.pdf"])(
  "embeddingInsertAttachments accepts the owner's file %s",
  async (filePath) => {
    await caller(1).embeddingInsertAttachments({ id: 10, filePath });
    expect(service.embeddingInsertAttachments).toHaveBeenCalledWith({
      id: 10, filePath,
    });
  },
);

test("embeddingDelete refuses another account's note", async () => {
  await expect(
    caller(2).embeddingDelete({ id: 10 }),
  ).rejects.toMatchObject(forbidden);
  expect(service.embeddingDelete).not.toHaveBeenCalled();
});

test.each([10, 99])(
  "ordinary users can clean up their own or an already deleted note (%s)",
  async (id) => {
    expect(await caller(1).embeddingDelete({ id })).toEqual({ ok: true });
    expect(service.embeddingDelete).toHaveBeenCalledWith({ id });
  },
);

test("the streaming rebuild is limited to administrators", async () => {
  await expect(
    caller(2).rebuildingEmbeddings({ force: true }),
  ).rejects.toMatchObject(forbidden);
  expect(service.rebuildEmbeddingIndex).not.toHaveBeenCalled();
  const results = [];
  for await (const item of await caller(1, "superadmin").rebuildingEmbeddings({
    force: true,
  }))
    results.push(item);
  expect(results.length).toBe(1);
});

test("the rebuild job and its progress are limited to administrators", async () => {
  for (const role of ["user", undefined]) {
    const member = caller(2, role);
    for (const call of [
      () => member.rebuildEmbeddingStart({}), () => member.rebuildEmbeddingResume(),
      () => member.rebuildEmbeddingRetryFailed(), () => member.rebuildEmbeddingStop(),
      () => member.rebuildEmbeddingProgress(),
    ]) await expect(call()).rejects.toMatchObject(forbidden);
  }
  expect(await caller(1, "superadmin").rebuildEmbeddingProgress()).toBeDefined();
});
