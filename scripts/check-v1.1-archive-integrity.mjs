import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const archivePath = path.resolve(
  root,
  process.argv[2] ?? "docs/archives/imperador-v1.1-web-dist.tar.gz",
);

function runTar(args) {
  const result = spawnSync("tar", args, {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 10 * 1024 * 1024,
  });

  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(result.stderr.trim() || `tar exited with ${result.status}`);
  }

  return result.stdout;
}

function assertSafeArchiveEntries(entries) {
  for (const entry of entries) {
    const normalized = path.posix.normalize(entry);
    if (
      path.posix.isAbsolute(entry) ||
      normalized === ".." ||
      normalized.startsWith("../")
    ) {
      throw new Error(`unsafe path in archive: ${entry}`);
    }
  }
}

async function findIndexFiles(directory, relativeDirectory = "") {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    if (entry.isSymbolicLink()) continue;
    const relativePath = path.posix.join(relativeDirectory, entry.name);
    if (entry.isDirectory()) {
      files.push(
        ...(await findIndexFiles(
          path.join(directory, entry.name),
          relativePath,
        )),
      );
    } else if (entry.isFile() && entry.name.toLowerCase() === "index.html") {
      files.push(relativePath);
    }
  }

  return files;
}

function parseAttributes(tagText) {
  const attributes = new Map();
  const attributePattern =
    /([^\s"'<>/=]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
  let match;

  while ((match = attributePattern.exec(tagText)) !== null) {
    attributes.set(
      match[1].toLowerCase(),
      match[2] ?? match[3] ?? match[4] ?? "",
    );
  }

  return attributes;
}

function isLocalResource(value) {
  const trimmed = value.trim();
  return (
    trimmed.length > 0 &&
    !trimmed.startsWith("#") &&
    !trimmed.startsWith("//") &&
    !/^[a-z][a-z\d+.-]*:/i.test(trimmed)
  );
}

function extractReferences(html) {
  const references = [];
  const tagPattern = /<([a-z][\w:-]*)\b([^>]*)>/gi;
  let match;

  while ((match = tagPattern.exec(html)) !== null) {
    const tagName = match[1].toLowerCase();
    const attributes = parseAttributes(match[2]);

    for (const attributeName of [
      "src",
      "poster",
      "data",
      "xlink:href",
      "data-src",
    ]) {
      const value = attributes.get(attributeName);
      if (value && isLocalResource(value)) references.push(value);
    }

    if (
      ["link", "image", "use", "source"].includes(tagName) ||
      ["img", "source", "video", "audio", "iframe", "object", "embed"].includes(
        tagName,
      )
    ) {
      const value = attributes.get("href");
      if (value && isLocalResource(value)) references.push(value);
    }

    if (["img", "source"].includes(tagName)) {
      const srcset = attributes.get("srcset");
      if (srcset) {
        for (const candidate of srcset.split(",")) {
          const value = candidate.trim().split(/\s+/, 1)[0];
          if (value && isLocalResource(value)) references.push(value);
        }
      }
    }
  }

  return [...new Set(references)];
}

function extractStylesheetReferences(html) {
  const references = [];
  const tagPattern = /<([a-z][\w:-]*)\b([^>]*)>/gi;
  let match;

  while ((match = tagPattern.exec(html)) !== null) {
    if (match[1].toLowerCase() !== "link") continue;
    const attributes = parseAttributes(match[2]);
    const rel = (attributes.get("rel") ?? "").toLowerCase().split(/\s+/);
    const href = attributes.get("href");
    if (rel.includes("stylesheet") && href && isLocalResource(href)) {
      references.push(href);
    }
  }

  return [...new Set(references)];
}

function removeCssComments(css) {
  let result = "";
  let quote;
  let escaped = false;

  for (let index = 0; index < css.length; index += 1) {
    const character = css[index];
    const next = css[index + 1];

    if (quote) {
      result += character;
      if (escaped) escaped = false;
      else if (character === "\\") escaped = true;
      else if (character === quote) quote = undefined;
      continue;
    }

    if (character === '"' || character === "'") {
      quote = character;
      result += character;
      continue;
    }

    if (character === "/" && next === "*") {
      const commentEnd = css.indexOf("*/", index + 2);
      if (commentEnd === -1) break;
      result += " ";
      index = commentEnd + 1;
      continue;
    }

    result += character;
  }

  return result;
}

function extractCssReferences(css) {
  const references = [];
  const urlPattern = /url\(\s*(?:(["'])(.*?)\1|([^)]*?))\s*\)/gi;
  const uncommentedCss = removeCssComments(css);
  let match;

  while ((match = urlPattern.exec(uncommentedCss)) !== null) {
    const value = (match[2] ?? match[3] ?? "").trim();
    if (isLocalResource(value)) references.push(value);
  }

  return [...new Set(references)];
}

function resolveReference(reference, pageDirectory) {
  const withoutQueryOrFragment = reference.split(/[?#]/, 1)[0];
  let decoded;
  try {
    decoded = decodeURIComponent(withoutQueryOrFragment);
  } catch {
    throw new Error(`invalid URL encoding in local reference: ${reference}`);
  }

  const relativeReference = decoded.replace(/^\/+/, "");
  const resolved = path.posix.normalize(
    path.posix.join(pageDirectory, relativeReference),
  );
  if (
    resolved === ".." ||
    resolved.startsWith("../") ||
    path.posix.isAbsolute(resolved)
  ) {
    throw new Error(
      `local reference escapes the archived page folder: ${reference}`,
    );
  }

  return resolved;
}

let temporaryDirectory;

try {
  const entries = runTar(["-tzf", archivePath]).split(/\r?\n/).filter(Boolean);
  if (entries.length === 0) throw new Error("archive is empty");
  assertSafeArchiveEntries(entries);

  temporaryDirectory = await mkdtemp(
    path.join(os.tmpdir(), "imperador-v1.1-archive-"),
  );
  runTar([
    "-xzf",
    archivePath,
    "-C",
    temporaryDirectory,
    "--no-same-owner",
    "--no-same-permissions",
  ]);

  const indexFiles = await findIndexFiles(temporaryDirectory);
  if (indexFiles.length !== 1) {
    throw new Error(
      indexFiles.length === 0
        ? "archive does not contain index.html"
        : `expected one index.html, found ${indexFiles.length}`,
    );
  }

  const indexRelativePath = indexFiles[0];
  const indexPath = path.join(
    temporaryDirectory,
    ...indexRelativePath.split("/"),
  );
  const html = await readFile(indexPath, "utf8");
  const pageDirectory = path.posix.dirname(indexRelativePath);
  const missing = [];
  const localHtmlReferences = extractReferences(html);

  for (const reference of localHtmlReferences) {
    const resolved = resolveReference(reference, pageDirectory);
    const resourcePath = path.join(temporaryDirectory, ...resolved.split("/"));
    try {
      await readFile(resourcePath);
    } catch (error) {
      if (error.code === "ENOENT" || error.code === "EISDIR") {
        missing.push(`${reference} (expected ${resolved})`);
      } else {
        throw error;
      }
    }
  }

  let cssReferenceCount = 0;
  for (const reference of extractStylesheetReferences(html)) {
    const stylesheetPath = resolveReference(reference, pageDirectory);
    const absoluteStylesheetPath = path.join(
      temporaryDirectory,
      ...stylesheetPath.split("/"),
    );
    let css;
    try {
      css = await readFile(absoluteStylesheetPath, "utf8");
    } catch (error) {
      if (error.code === "ENOENT" || error.code === "EISDIR") continue;
      throw error;
    }

    const stylesheetDirectory = path.posix.dirname(stylesheetPath);
    const cssReferences = extractCssReferences(css);
    cssReferenceCount += cssReferences.length;
    for (const cssReference of cssReferences) {
      const referenceDirectory = cssReference.startsWith("/")
        ? pageDirectory
        : stylesheetDirectory;
      const resolved = resolveReference(cssReference, referenceDirectory);
      const resourcePath = path.join(temporaryDirectory, ...resolved.split("/"));
      try {
        await readFile(resourcePath);
      } catch (error) {
        if (error.code === "ENOENT" || error.code === "EISDIR") {
          missing.push(`${cssReference} in ${reference} (expected ${resolved})`);
        } else {
          throw error;
        }
      }
    }
  }

  if (missing.length > 0) {
    throw new Error(
      `missing local resources referenced by index.html or linked CSS:\n  ${missing.join("\n  ")}`,
    );
  }

  console.log(
    `V1.1 archive is valid: ${indexRelativePath}, all ${localHtmlReferences.length} local HTML references, and all ${cssReferenceCount} local CSS references are present.`,
  );
} catch (error) {
  console.error(`V1.1 archive integrity check failed: ${error.message}`);
  process.exitCode = 1;
} finally {
  if (temporaryDirectory) {
    await rm(temporaryDirectory, { recursive: true, force: true });
  }
}
