// Disposable local-only preview. Never uses the normal application entrypoint.
import { createRequire } from "node:module";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
if (process.argv.includes("--stop")) {
  const info = JSON.parse(
    await readFile(path.join(root, ".local/study-preview.json"), "utf8"),
  );
  if (typeof info.runId !== "string" || !/^[0-9a-f-]{36}$/.test(info.runId))
    throw new Error(
      "The active preview does not support graceful stop; close its own terminal with Ctrl+C.",
    );
  await writeFile(
    path.join(root, ".local/study-preview-control.json"),
    JSON.stringify({ runId: info.runId, action: "stop" }),
  );
  console.log("Graceful stop requested for the recorded disposable preview.");
  process.exit(0);
}
const requireApi = createRequire(
  path.join(root, "artifacts/api-server/package.json"),
);
const { build } = requireApi("esbuild");
// Keep the bundle beside API node_modules so its external dependencies resolve naturally.
const output = path.join(
  root,
  "artifacts/api-server/.test-dist/manual-study-preview.mjs",
);
await mkdir(path.dirname(output), { recursive: true });
await build({
  entryPoints: [
    path.join(root, "artifacts/api-server/tests/manual-study-preview.ts"),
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
if (process.argv.includes("--build-only")) {
  console.log("Disposable preview bundle prepared.");
} else {
  // Do not forward service credentials, Replit context or NODE_OPTIONS into the preview.
  const env = {};
  for (const name of [
    "PATH",
    "Path",
    "SystemRoot",
    "SYSTEMROOT",
    "windir",
    "WINDIR",
    "TEMP",
    "TMP",
    "ComSpec",
    "USERPROFILE",
    "HOME",
    "APPDATA",
    "LOCALAPPDATA",
  ]) {
    if (process.env[name] !== undefined) env[name] = process.env[name];
  }
  Object.assign(env, { NODE_ENV: "development", IMPERADOR_PREVIEW_ROOT: root });
  const child = spawnSync(process.execPath, [output], {
    cwd: root,
    env,
    stdio: "inherit",
  });
  process.exitCode = child.status ?? 1;
}
