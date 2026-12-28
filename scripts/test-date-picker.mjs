import { createRequire } from "node:module";
import { mkdir, rm } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const requireApi = createRequire(
  path.join(root, "artifacts/api-server/package.json"),
);
const { build } = requireApi("esbuild");
const artifact = path.join(root, "artifacts/imperador-cockpit");
const outDir = path.resolve(artifact, ".test-dist");
if (path.dirname(outDir) !== artifact)
  throw new Error("Unsafe test output directory.");
await mkdir(outDir, { recursive: true });
const output = path.join(outDir, "date-picker.test.mjs");
try {
  await build({
    entryPoints: [
      path.join(
        artifact,
        "src/components/ui/date-picker.test.ts",
      ),
    ],
    outfile: output,
    platform: "node",
    format: "esm",
    bundle: true,
  });
  const timeZones = ["America/Los_Angeles", "Pacific/Kiritimati"];
  for (const timeZone of timeZones) {
    console.log(`Running date-picker tests with TZ=${timeZone}`);
    const result = spawnSync(process.execPath, ["--test", output], {
      stdio: "inherit",
      env: { ...process.env, TZ: timeZone },
    });
    if (result.error) throw result.error;
    if (result.status !== 0) process.exitCode = result.status ?? 1;
  }
} finally {
  await rm(output, { force: true });
}
