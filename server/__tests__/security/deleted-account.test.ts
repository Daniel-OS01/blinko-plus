import { afterAll, beforeAll, beforeEach, expect, mock, setSystemTime, test } from "bun:test";
import express from "express";

process.env.JWT_SECRET = "deleted-account-test-secret";
const accounts = new Map<number, any>();
let queries = 0;
const emptyTable = new Proxy({}, {
  get: (_target, method) => async () =>
    String(method).startsWith("find") && method !== "findMany" ? null : [],
});
const accountTable = {
  findUnique: async ({ where }: any) => {
    queries++;
    return accounts.get(where.id) ?? null;
  },
  findFirst: async ({ where }: any) => accounts.get(where.id) ?? null,
  delete: async ({ where }: any) => accounts.delete(where.id),
  updateMany: async () => ({ count: 0 }),
};
const prisma: any = new Proxy({}, {
  get: (_target, table) => {
    if (table === "accounts") return accountTable;
    if (table === "$transaction") return async (fn: any) => fn(prisma);
    return emptyTable;
  },
});
mock.module("../../prisma", () => ({ prisma }));
mock.module("../../../prisma/seed", () => ({
  hashPassword: async () => "hash",
  verifyPassword: async () => false,
}));
mock.module("../../../prisma/seedData", () => ({ createSeed: async () => {} }));
mock.module("../../routerTrpc/config", () => ({ getGlobalConfig: async () => ({}) }));
mock.module("../../routerTrpc/note", () => ({ deleteNotes: async () => {} }));

const { cache } = await import("../../../shared/lib/cache");
const { generateToken, getTokenFromRequest, verifyToken } = await import("../../lib/helper");
const { createContext } = await import("../../context");
const { userRouter } = await import("../../routerTrpc/user");
const { default: auth } = await import("../../routerExpress/auth");

let server: ReturnType<express.Express["listen"]>;
let origin: string;
let token: string;
beforeAll(async () => {
  const app = express();
  app.use("/api/auth", auth);
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  origin = `http://127.0.0.1:${(server.address() as any).port}`;
});
afterAll(() => server.close());
beforeEach(async () => {
  cache.clear();
  accounts.clear();
  accounts.set(1, { id: 1, name: "admin", role: "superadmin" });
  accounts.set(2, { id: 2, name: "member", role: "user" });
  token = await generateToken(accounts.get(2));
  queries = 0;
});

const check = async () => {
  const header = { headers: { authorization: `Bearer ${token}` }, query: {} } as any;
  return {
    verify: Boolean(await verifyToken(token)),
    header: Boolean(await getTokenFromRequest(header)),
    query: Boolean(await getTokenFromRequest({ headers: {}, query: { token } } as any)),
    context: Boolean((await createContext(header, {} as any)).id),
    profile: (await fetch(origin + "/api/auth/profile", header)).status,
  };
};
const accepted = { verify: true, header: true, query: true, context: true, profile: 200 };
const rejected = { verify: false, header: false, query: false, context: false, profile: 401 };

test("a token works while its account exists, with one query for many requests", async () => {
  expect(await check()).toEqual(accepted);
  expect(await check()).toEqual(accepted);
  expect(queries).toBe(3); // One shared lookup, plus one by each profile request itself.
});
test("a token without an account is rejected everywhere", async () => {
  accounts.delete(2);
  expect(await check()).toEqual(rejected);
});
test("deleting an account rejects its token at once, despite the cache", async () => {
  expect(await check()).toEqual(accepted);
  const admin = userRouter.createCaller({ id: "1", sub: "1", name: "admin", role: "superadmin" } as any);
  await admin.deleteUser({ id: 2 });
  expect(accounts.has(2)).toBe(false);
  expect(await check()).toEqual(rejected);
});
test("an account removed outside this process is rejected once the cache expires", async () => {
  const start = Date.now();
  try {
    expect(await verifyToken(token)).not.toBeNull();
    accounts.delete(2);
    setSystemTime(new Date(start + 21 * 1000));
    expect(await verifyToken(token)).toBeNull();
  } finally {
    setSystemTime();
  }
});
