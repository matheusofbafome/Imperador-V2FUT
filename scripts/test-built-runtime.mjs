// Smoke-test the actual production bundles with disposable local data and no service credentials.
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const temp = await mkdtemp(path.join(tmpdir(), "imperador-built-check-"));
assert(path.resolve(temp).startsWith(path.resolve(tmpdir()) + path.sep));
const probe = createServer();
probe.listen(0, "127.0.0.1");
await once(probe, "listening");
const port = probe.address().port;
await new Promise((resolve) => probe.close(resolve));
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
Object.assign(env, {
  NODE_ENV: "test",
  V1_MODE: "local",
  PORT: String(port),
  V1_DATA_DIR: temp,
});
const child = fork(path.join(root, "artifacts/api-server/dist/index.mjs"), [], {
  cwd: root,
  env,
  stdio: ["ignore", "pipe", "pipe", "ipc"],
});
let stderr = "";
child.stderr.on("data", (chunk) => {
  stderr = (stderr + chunk).slice(-6000);
});
child.stdout.resume();
const exit = once(child, "exit");
let started = false;
try {
  await Promise.race([
    once(child, "message").then(([message]) => {
      assert.equal(message.type, "ready");
      started = true;
    }),
    exit.then(([code]) => {
      throw new Error(`Built server exited ${code}: ${stderr}`);
    }),
    new Promise((_, reject) => {
      const timer = setTimeout(
        () => reject(new Error("Built server readiness timed out")),
        45000,
      );
      timer.unref();
    }),
  ]);
  const origin = `http://127.0.0.1:${port}`;
  for (const route of [
    "/",
    "/estudos",
    "/geral",
    "/tratamento",
    "/projetos/teste/desenvolvimento",
  ]) {
    const response = await fetch(origin + route);
    assert.equal(response.status, 200, route);
    const html = await response.text();
    assert.match(html, /id="root"/);
    assert.match(response.headers.get("content-type"), /text\/html/);
    if (route === "/") {
      const asset = html.match(/src="([^\"]+\.js)"/)[1];
      const script = await fetch(origin + asset);
      assert.equal(script.status, 200);
      assert.match(script.headers.get("content-type"), /javascript/);
    }
  }
  assert.equal((await fetch(origin + "/api/healthz")).status, 200);
  const session = await fetch(origin + "/api/session");
  assert.equal(session.status, 200);
  assert.equal((await session.json()).mode, "local");
  assert.equal((await fetch(origin + "/.env")).status, 404);
  const missingApi = await fetch(origin + "/api/does-not-exist");
  assert.notEqual(
    missingApi.headers.get("content-type")?.includes("text/html"),
    true,
  );
  console.log(
    "Built runtime passed: migrations, session, API, SPA deep links, static assets and hidden-file rejection.",
  );
} finally {
  if (child.exitCode === null) {
    if (started && child.connected) child.send({ type: "shutdown" });
    else child.kill();
    await exit;
  }
  await rm(temp, { recursive: true, force: true });
}
