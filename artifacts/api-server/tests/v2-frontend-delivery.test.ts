import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { it } from "node:test";
import { createFrontendHandler } from "../src/frontend-static";

it("V2 #28 interface compilada resolve deep links sem capturar API/OAuth nem expor arquivos fora do build", async () => {
  const dir = await mkdtemp(join(tmpdir(), "imperador-static-"));
  const root = join(dir, "public");
  await mkdir(join(root, "assets"), { recursive: true });
  await writeFile(join(root, "index.html"), "<html>Imperador sintético</html>");
  await writeFile(join(root, "assets", "app.js"), "export const ok=true;");
  await writeFile(join(dir, "private.txt"), "Não expor");
  const handler = createFrontendHandler(root);
  const server = createServer((req, res) => {
    void handler(req, res).then((done) => {
      if (!done) {
        res.writeHead(418);
        res.end("API");
      }
    });
  });
  try {
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const deep = await fetch(
      base + "/projetos/00000000-0000-4000-8000-000000000001/desenvolvimento",
    );
    assert.equal(deep.status, 200);
    assert.match(await deep.text(), /Imperador/);
    assert.equal(deep.headers.get("cache-control"), "no-cache");
    const asset = await fetch(base + "/assets/app.js");
    assert.equal(asset.status, 200);
    assert.match(asset.headers.get("content-type")!, /javascript/);
    assert.equal((await fetch(base + "/api/v1/tasks")).status, 418);
    assert.equal(
      (await fetch(base + "/.well-known/oauth-authorization-server")).status,
      418,
    );
    assert.equal((await fetch(base + "/oauth/authorize")).status, 418);
    assert.equal((await fetch(base + "/%2e%2e%2fprivate.txt")).status, 404);
    assert.equal((await fetch(base + "/.env")).status, 404);
    assert.equal((await fetch(base + "/assets/missing.js")).status, 404);
    const head = await fetch(base + "/", { method: "HEAD" });
    assert.equal(head.status, 200);
    assert.equal(await head.text(), "");
  } finally {
    if (server.listening)
      await new Promise<void>((r) => server.close(() => r()));
    await rm(dir, { recursive: true, force: true });
  }
});
