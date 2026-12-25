import { expect, mock, test } from "bun:test";

const notes = [{ id: 10, accountId: 1 }];
const account = {
  id: 2, name: "bob", nickname: "Bob", image: "", loginType: "",
};
const findShares = mock(async (_args: any) => [
  { noteId: 10, accountId: 2, canEdit: true, account },
]);
mock.module("../../prisma", () => ({
  prisma: {
    notes: {
      findFirst: async ({ where }: any) =>
        notes.find(
          (note) => note.id === where.id && note.accountId === where.accountId,
        ) ?? null,
    },
    noteInternalShare: { findMany: findShares },
  },
}));
mock.module("../../routerTrpc/config", () => ({
  getGlobalConfig: async () => ({}),
}));
mock.module("../../lib/files", () => ({ FileService: {} }));
mock.module("../../lib/helper", () => ({ SendWebhook: () => {} }));
mock.module("../../aiServer", () => ({ AiService: {} }));
mock.module("../../aiServer/aiModelFactory", () => ({ AiModelFactory: {} }));

const { noteRouter } = await import("../../routerTrpc/note");
const caller = (id: number) =>
  noteRouter.createCaller({
    id: String(id), sub: String(id), name: `user-${id}`, role: "user",
  } as any);

test.each([
  ["a recipient", 2],
  ["an unrelated user", 3],
])("%s cannot list who a note is shared with", async (_name, id) => {
  await expect(
    caller(id).getInternalSharedUsers({ id: 10 }),
  ).rejects.toMatchObject({ code: "NOT_FOUND" });
  expect(findShares).not.toHaveBeenCalled();
});

test("the owner sees the share list", async () => {
  expect(await caller(1).getInternalSharedUsers({ id: 10 })).toEqual([
    { ...account, canEdit: true },
  ]);
});
