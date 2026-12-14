import { createRequire } from "node:module";
import { mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const requireApi = createRequire(
  path.join(root, "artifacts/api-server/package.json"),
);
const { build } = requireApi("esbuild");
const artifact = path.join(root, "artifacts/api-server");
const outDir = path.join(artifact, ".test-dist");
const output = path.join(outDir, "authenticated-module-flows.e2e.mjs");

await mkdir(outDir, { recursive: true });
try {
  await build({
    entryPoints: [
      path.join(root, "scripts/tests/authenticated-module-flows.e2e.ts"),
    ],
    outfile: output,
    platform: "node",
    format: "esm",
    bundle: true,
    external: [
      "@electric-sql/pglite",
      "pg",
      "pdfjs-dist",
      "pino",
      "pino-pretty",
      "thread-stream",
    ],
  });
  const result = spawnSync(process.execPath, [output], {
    cwd: root,
    stdio: "inherit",
    env: {
      ...process.env,
      NODE_ENV: "development",
      IMPERADOR_E2E_ROOT: root,
    },
  });
  process.exitCode = result.status ?? 1;
} finally {
  await rm(output, { force: true });
}
