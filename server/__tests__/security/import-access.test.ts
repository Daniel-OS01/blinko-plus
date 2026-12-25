import { afterAll, beforeEach, expect, mock, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const directory = await mkdtemp(path.join(os.tmpdir(), "blinko-import-"));
let storage = "local";
let rows: any[] = [];
let imported: string[] = [];
let s3Commands: string[] = [];
const restored = mock(() => {});
mock.module("../../../shared/lib/pathConstant", () => ({
  UPLOAD_FILE_PATH: directory,
  TEMP_PATH: path.join(directory, "temp"),
}));
mock.module("../../prisma", () => ({
  prisma: {
    attachments: {
      findFirst: async ({ where }: any) =>
        rows.find((row) => row.path === where.path) ?? null,
      delete: async ({ where }: any) => {
        rows = rows.filter((row) => row.id !== where.id);
      },
    },
  },
}));
mock.module("../../routerTrpc/config", () => ({
  getGlobalConfig: async () => ({ objectStorage: storage, s3Bucket: "test" }),
}));
mock.module("../../jobs/dbjob", () => ({
  DBJob: {
    async *RestoreDB() {
      restored();
      yield { type: "success" };
    },
  },
}));
mock.module("../../jobs/archivejob", () => ({ ArchiveJob: {} }));
mock.module("../../jobs/memosJob", () => ({
  Memos: class {
    async initDB() {
      restored();
    }
    async *importMemosDB() {}
    async *importFiles() {}
    async closeDB() {}
  },
}));
mock.module("../../jobs/markdownJob", () => ({
  MarkdownImporter: class {
    async *importMarkdown(file: string) {
      imported.push(await Bun.file(file).text());
      yield { type: "success" };
    }
  },
}));
mock.module("../../lib/pgBoss", () => ({ getPgBoss: async () => ({}) }));
mock.module("../../lib/exportDownload", () => ({
  EXPORT_DOWNLOAD_TTL_MS: 1,
  exportDownloadUrl: async () => "",
}));

const { FileService } = await import("../../lib/files");
(FileService as any).getS3Client = async () => ({
  s3ClientInstance: {
    send: async (command: any) => {
      s3Commands.push(`${command.constructor.name}:${command.input.Key}`);
      return { Body: [Buffer.from("s3 note")] };
    },
  },
});
const { taskRouter } = await import("../../routerTrpc/task");
const run = async (
  id: number,
  filePath: string,
  procedure = "importFromMarkdown",
  role = "user",
) => {
  const caller: any = taskRouter.createCaller({
    id: String(id), sub: String(id), name: `user-${id}`, role,
  } as any);
  for await (const _ of await caller[procedure]({ filePath })) {
  }
};
const local = path.join(directory, "note.md");

beforeEach(async () => {
  storage = "local";
  imported = [];
  s3Commands = [];
  restored.mockClear();
  await writeFile(local, "owner note");
  rows = [
    { id: 1, path: "/api/file/note.md", accountId: 1 },
    { id: 2, path: "/api/s3file/dir/note.md", accountId: 1 },
  ];
});
afterAll(() => rm(directory, { recursive: true, force: true }));

test("the uploader imports a local file and the upload is cleaned up", async () => {
  await run(1, "/api/file/note.md");
  expect(imported).toEqual(["owner note"]);
  expect(existsSync(local)).toBe(false);
  expect(rows.map((row) => row.id)).toEqual([2]);
});
test("the uploader imports an S3 file and the object is cleaned up", async () => {
  storage = "s3";
  await run(1, "/api/s3file/dir/note.md");
  expect(imported).toEqual(["s3 note"]);
  expect(s3Commands).toEqual([
    "GetObjectCommand:dir/note.md",
    "DeleteObjectCommand:dir/note.md",
  ]);
  expect(rows.map((row) => row.id)).toEqual([1]);
});
test.each(["/api/file/note.md", "/api/s3file/dir/note.md"])(
  "another user can neither read nor delete %s",
  async (filePath) => {
    if (filePath.includes("s3file")) storage = "s3";
    await expect(run(2, filePath)).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(imported).toEqual([]);
    expect(s3Commands).toEqual([]);
    expect(existsSync(local)).toBe(true);
    expect(rows).toHaveLength(2);
  },
);
test("a file shared with the caller is imported but kept for its owner", async () => {
  rows[0].note = {
    accountId: 1, isShare: false, internalShares: [{ accountId: 2 }],
  };
  await run(2, "/api/file/note.md");
  expect(imported).toEqual(["owner note"]);
  expect(existsSync(local)).toBe(true);
  expect(rows).toHaveLength(2);
});
test("unregistered aliases of a stored file are refused", async () => {
  for (const alias of ["note.md", "/note.md", "/api/file//note.md"])
    await expect(run(1, alias)).rejects.toMatchObject({ code: "FORBIDDEN" });
  expect(existsSync(local)).toBe(true);
});
test.each(["importFromMarkdown", "importFromBlinko", "importFromMemos"])(
  "%s rejects traversal and unknown files, even for an administrator",
  async (procedure) => {
    for (const bad of ["/api/file/../note.md", "/api/s3file/../note.md"])
      await expect(
        run(1, bad, procedure, "superadmin"),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      run(1, "/api/file/missing.db", procedure, "superadmin"),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(imported).toEqual([]);
    expect(restored).not.toHaveBeenCalled();
  },
);
test("an administrator can still restore a backup", async () => {
  await writeFile(path.join(directory, "backup.bko"), "backup");
  await run(1, "/api/file/backup.bko", "importFromBlinko", "superadmin");
  expect(restored).toHaveBeenCalledTimes(1);
});
