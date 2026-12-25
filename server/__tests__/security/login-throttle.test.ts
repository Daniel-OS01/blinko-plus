import { afterAll, beforeAll, beforeEach, expect, mock, test } from "bun:test";
import express from "express";
import { createExpressMiddleware } from "@trpc/server/adapters/express";

let checkedHashes: string[] = [];
let databaseDown = false;
const account = (name: string) => ({
  id: 1, name, nickname: name, role: "user", image: "", loginType: "", password: "pbkdf2:salt:real",
});
const find = (name: string) => {
  if (databaseDown) throw new Error("Database unavailable");
  if (!name) return account("link-target"); // looked up by id
  return name.startsWith("missing") ? null : account(name);
};
mock.module("../../prisma", () => ({
  prisma: {
    session: {},
    accounts: {
      findFirst: async ({ where }: any) => find(where.name),
      findMany: async ({ where }: any) => [find(where.name)].filter(Boolean),
      update: async () => ({}),
    },
  },
}));
mock.module("../../../prisma/seed", () => ({
  hashPassword: async () => "hash",
  verifyPassword: async (password: string, hash: string) => {
    checkedHashes.push(hash);
    return password === "correct" && hash === "pbkdf2:salt:real";
  },
}));
mock.module("../../../prisma/seedData", () => ({ createSeed: async () => {} }));
mock.module("../../routerTrpc/config", () => ({ getGlobalConfig: async () => ({}) }));
mock.module("../../routerTrpc/note", () => ({ deleteNotes: async () => {} }));
mock.module("../../lib/helper", () => ({
  generateTOTP: () => "",
  generateTOTPQRCode: () => "",
  verifyTOTP: () => false,
  verifyToken: async () => null,
  getTokenFromRequest: async () => null,
  getNextAuthSecret: async () => "test-secret",
  generateToken: async () => "TEST_SESSION",
  generateApiToken: async () => "TEST_API",
}));
const { configureSession } = await import("../../routerExpress/auth/config");
const { default: auth } = await import("../../routerExpress/auth");
const { userRouter } = await import("../../routerTrpc/user");
const { createContext } = await import("../../context");
const { LoginLimit } = await import("../../lib/loginLimit");

let server: ReturnType<express.Express["listen"]>;
let origin: string;
beforeAll(async () => {
  const app = express();
  app.set("trust proxy", 1);
  app.use(express.json());
  await configureSession(app);
  app.use("/api/auth", auth);
  app.use("/trpc", createExpressMiddleware({
    router: userRouter,
    createContext: ({ req, res }) => createContext(req as any, res as any) as any,
  }));
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  origin = `http://127.0.0.1:${(server.address() as any).port}`;
});
afterAll(() => server.close());
beforeEach(() => {
  checkedHashes = [];
  databaseDown = false;
});

const post = (path: string, body: any, ip: string) =>
  fetch(origin + path, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Forwarded-For": ip },
    body: JSON.stringify(body),
  });
const entries = {
  express: (name: any, password: any, ip = "192.0.2.1") =>
    post("/api/auth/login", { username: name, password }, ip),
  trpc: (name: any, password: any, ip = "192.0.2.1") =>
    post("/trpc/login", { json: { name, password } }, ip),
};

for (const [entry, login] of Object.entries(entries)) {
  test(`${entry}: the 11th failed login is refused for that account and address only`, async () => {
    const name = `limited-${entry}`;
    for (let i = 0; i < 10; i++) expect((await login(name, "wrong")).status).toBe(401);
    const refused = await login(name, "correct");
    expect(refused.status).toBe(429);
    expect(await refused.text()).toContain("Too many login attempts");
    expect((await login(`other-${entry}`, "correct")).status).toBe(200);
    expect((await login(name, "correct", "192.0.2.2")).status).toBe(200);
  });
  test(`${entry}: a correct login resets the count`, async () => {
    const name = `reset-${entry}`;
    for (let round = 0; round < 2; round++) {
      for (let i = 0; i < 9; i++) expect((await login(name, "wrong")).status).toBe(401);
      expect((await login(name, "correct")).status).toBe(200);
    }
  });
  test(`${entry}: parallel attempts cannot exceed the limit`, async () => {
    const statuses = await Promise.all(
      Array.from({ length: 15 }, async () => (await login(`parallel-${entry}`, "wrong")).status),
    );
    expect(statuses.filter((status) => status === 401)).toHaveLength(10);
    expect(statuses.filter((status) => status === 429)).toHaveLength(5);
  });
  test(`${entry}: an unknown account answers like a wrong password`, async () => {
    const wrong = await login(`known-${entry}`, "wrong");
    const unknown = await login(`missing-${entry}`, "wrong");
    expect(unknown.status).toBe(wrong.status);
    expect(await unknown.text()).toBe(await wrong.text());
    expect(checkedHashes).toHaveLength(2);
    expect(checkedHashes[1]).toMatch(/^pbkdf2:/);
  });
  test(`${entry}: server errors do not use up attempts`, async () => {
    const name = `outage-${entry}`;
    databaseDown = true;
    for (let i = 0; i < 11; i++) expect((await login(name, "correct")).status).toBe(500);
    databaseDown = false;
    expect((await login(name, "correct")).status).toBe(200);
  });
}

test("both entry points share one count", async () => {
  for (let i = 0; i < 5; i++) {
    await entries.express("shared", "wrong");
    await entries.trpc("shared", "wrong");
  }
  expect((await entries.express("shared", "wrong")).status).toBe(429);
  expect((await entries.trpc("shared", "wrong")).status).toBe(429);
});
test("a login name that is not text is rejected before the database", async () => {
  databaseDown = true;
  expect((await entries.express({ contains: "a" }, "correct")).status).toBe(401);
});
test("a full limiter evicts the oldest entry and still admits new clients", () => {
  const limit = new LoginLimit(2);
  for (let i = 0; i < 10; i++) expect(limit.take("a", 0)).toBe(true);
  expect(limit.take("a", 0)).toBe(false);
  expect(limit.take("b", 1)).toBe(true);
  expect(limit.take("c", 2)).toBe(true);
  expect((limit as any).entries.size).toBe(2);
  expect((limit as any).entries.has("a")).toBe(false);
});
test("the limit ends after 15 minutes", () => {
  const limit = new LoginLimit();
  for (let i = 0; i < 10; i++) limit.take("a", 0);
  expect(limit.take("a", 15 * 60 * 1000 - 1)).toBe(false);
  expect(limit.take("a", 15 * 60 * 1000)).toBe(true);
});

test("linking another account shares the login count", async () => {
  const caller = userRouter.createCaller({ id: "2", name: "member", role: "user", ip: "10.9.9.9" } as any);
  const link = (originalPassword: string) => caller.linkAccount({ id: 1, originalPassword });
  expect(await link("correct")).toBe(true);
  for (let i = 0; i < 10; i++) await expect(link("wrong")).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  await expect(link("correct")).rejects.toMatchObject({ code: "TOO_MANY_REQUESTS" });
});
