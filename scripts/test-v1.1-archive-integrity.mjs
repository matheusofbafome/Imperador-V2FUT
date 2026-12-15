import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const checkerPath = path.join(root, "scripts/check-v1.1-archive-integrity.mjs");
const temporaryDirectory = await mkdtemp(
  path.join(os.tmpdir(), "v1.1-archive-integrity-test-"),
);

async function createArchive(name, css) {
  const sourceDirectory = path.join(temporaryDirectory, `${name}-source`);
  const assetsDirectory = path.join(sourceDirectory, "dist", "assets");
  const archivePath = path.join(temporaryDirectory, `${name}.tar.gz`);
  await mkdir(assetsDirectory, { recursive: true });
  await writeFile(
    path.join(sourceDirectory, "dist", "index.html"),
    '<html><head><link rel="stylesheet" href="./assets/site.css"></head></html>',
  );
  await writeFile(path.join(assetsDirectory, "site.css"), css);
  await writeFile(path.join(assetsDirectory, "present.svg"), "<svg></svg>");

  const result = spawnSync(
    "tar",
    ["-czf", archivePath, "-C", sourceDirectory, "dist"],
    { encoding: "utf8" },
  );
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(result.stderr.trim() || `tar exited with ${result.status}`);
  }

  return archivePath;
}

function checkArchive(archivePath) {
  return spawnSync(process.execPath, [checkerPath, archivePath], {
    cwd: root,
    encoding: "utf8",
  });
}

try {
  const validArchive = await createArchive(
    "valid",
    `
      .icon { background-image: url("./present.svg"); }
      .remote { background-image: url("https://cdn.example.test/image.png"); }
      .embedded { background-image: url(data:image/png;base64,AAAA); }
      /* .ignored { background-image: url("./missing-comment.png"); } */
    `,
  );
  const validResult = checkArchive(validArchive);
  assert.equal(
    validResult.status,
    0,
    `local CSS reference should pass and remote/data references should be ignored:\n${validResult.stderr}`,
  );

  const invalidArchive = await createArchive(
    "invalid",
    '.font { src: url("./missing.woff2") format("woff2"); }',
  );
  const invalidResult = checkArchive(invalidArchive);
  assert.notEqual(invalidResult.status, 0, "missing CSS resource should fail");
  assert.match(invalidResult.stderr, /missing\.woff2/);
  assert.match(invalidResult.stderr, /dist\/assets\/missing\.woff2/);

  console.log(
    "V1.1 archive integrity tests passed: missing CSS resources fail; present, external, and data URLs behave as expected.",
  );
} finally {
  await rm(temporaryDirectory, { recursive: true, force: true });
}
