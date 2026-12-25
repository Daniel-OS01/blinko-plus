import { fileURLToPath } from "node:url";
import path from "node:path";
import { readdirSync } from "node:fs";

// Bun module mocks are process-wide. Isolate suites so one route fixture cannot
// accidentally supply another suite's database or transport implementation.
const cwd = fileURLToPath(new URL("..", import.meta.url));
const failed: string[] = [];
const suites = readdirSync(path.join(cwd, "__tests__/security"))
  .filter((file) => file.endsWith(".test.ts"))
  .sort();
if (suites.length === 0) throw new Error("No security suites found");
for (const suite of suites) {
  const result = Bun.spawnSync(
    [
      process.execPath,
      "test",
      path.join("__tests__/security", suite),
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
