import { createRequire } from "node:module";
import { mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cockpitDir = path.join(root, "artifacts/imperador-cockpit");
const requireCockpit = createRequire(path.join(cockpitDir, "package.json"));
const { build } = createRequire(
  path.join(root, "artifacts/api-server/package.json"),
)("esbuild");
const outputDir = path.join(root, "artifacts/api-server/.test-dist");
const output = path.join(outputDir, "chart-chunk-loading.e2e.mjs");
const port = "20561";

await mkdir(outputDir, { recursive: true });
const productionBuild = spawnSync(
  "pnpm",
  ["--filter", "@workspace/imperador-cockpit", "run", "build"],
  {
    cwd: root,
    stdio: "inherit",
    env: {
      ...process.env,
      NODE_ENV: "production",
      PORT: port,
      BASE_PATH: "/",
    },
  },
);
if (productionBuild.error) throw productionBuild.error;
if (productionBuild.status !== 0) process.exit(productionBuild.status ?? 1);

try {
  await build({
    entryPoints: [path.join(root, "scripts/tests/chart-chunk-loading.e2e.ts")],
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
      NODE_ENV: "test",
      IMPERADOR_E2E_ROOT: root,
      REPLIT_PLAYWRIGHT_CHROMIUM_EXECUTABLE:
        process.env.REPLIT_PLAYWRIGHT_CHROMIUM_EXECUTABLE ??
        process.env.CHROMIUM_PATH ??
        "/repl/tools/bin/chromium",
    },
  });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  await rm(output, { force: true });
}
