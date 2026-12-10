import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const action = process.argv[2];
if (!["build", "start"].includes(action))
  throw new Error("Use build ou start.");
const env = {
  ...process.env,
  PORT: process.env.PORT || "5000",
  BASE_PATH: process.env.BASE_PATH || "/",
};
if (action === "start" && env.V1_MODE !== "hosted") {
  throw new Error(
    "start:replit exige V1_MODE=hosted e a configuração validada de banco e autenticação. Para testes descartáveis, use node scripts/start-study-preview.mjs.",
  );
}
if (action === "start") env.NODE_ENV = "production";
const packageManager = process.env.npm_execpath;
if (action === "build" && !packageManager)
  throw new Error("Execute corepack pnpm run build:replit.");
const args =
  action === "build"
    ? [packageManager, "run", "build"]
    : [
        "--enable-source-maps",
        fileURLToPath(
          new URL("../artifacts/api-server/dist/index.mjs", import.meta.url),
        ),
      ];
const result = spawnSync(process.execPath, args, {
  cwd: root,
  env,
  stdio: "inherit",
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
