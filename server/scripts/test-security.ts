import { fileURLToPath } from "node:url";
import path from "node:path";

// Bun module mocks are process-wide. Isolate suites so one route fixture cannot
// accidentally supply another suite's database or transport implementation.
const cwd = fileURLToPath(new URL("..", import.meta.url));
const failed: string[] = [];
for (const suite of [
  "policies",
  "attachment-binding",
  "file-urls",
  "exports",
  "file-storage",
  "import-access",
  "embedding-access",
  "internal-shares",
  "oauth-callback",
  "pending-two-factor",
  "authorization",
  "token-scope",
  "post-process-tools",
  "http-auth",
  "login-throttle",
  "deleted-account",
  "http-files",
  "public-http",
  "public-runtime",
  "public-routes",
  "public-notes",
  "public-shares",
  "plugin",
  "mcp",
  "mcp-process",
]) {
  const result = Bun.spawnSync(
    [
      process.execPath,
      "test",
      path.join("__tests__/security", `${suite}.test.ts`),
    ],
    { cwd, stdout: "inherit", stderr: "inherit" },
  );
  if (result.exitCode !== 0) failed.push(suite);
}
// Report every failure. Stopping at the first one hides the suites after it.
if (failed.length) {
  console.error(`Failed security suites: ${failed.join(", ")}`);
  process.exit(1);
}
