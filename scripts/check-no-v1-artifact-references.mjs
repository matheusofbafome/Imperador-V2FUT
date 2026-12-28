import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const requiredConfigFiles = [
  ".replit",
  "package.json",
  "pnpm-workspace.yaml",
  "scripts/replit-runtime.mjs",
];
const violations = [];
const forbiddenPaths =
  /(?:^|[^A-Za-z0-9_-])v1[\\/]+apps[\\/]+web[\\/]+(?:dist|node_modules)(?![A-Za-z0-9_-])|(?:^|[^A-Za-z0-9_-])v1[\\/]+node_modules(?![A-Za-z0-9_-])/g;

async function collectConfigFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    const absolutePath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== "node_modules" && entry.name !== "dist") {
        files.push(...(await collectConfigFiles(absolutePath)));
      }
    } else if (
      entry.isFile() &&
      (entry.name === "package.json" ||
        entry.name === "artifact.toml" ||
        entry.name === ".replit")
    ) {
      files.push(absolutePath);
    }
  }

  return files;
}

const configFiles = new Set(
  requiredConfigFiles.map((file) => path.join(root, file)),
);
for (const directory of ["artifacts", "lib", "scripts"]) {
  for (const file of await collectConfigFiles(path.join(root, directory))) {
    configFiles.add(file);
  }
}

for (const filePath of configFiles) {
  const contents = await readFile(filePath, "utf8");
  const lines = contents.split(/\r?\n/);

  for (const [index, line] of lines.entries()) {
    forbiddenPaths.lastIndex = 0;
    let match;
    while ((match = forbiddenPaths.exec(line)) !== null) {
      violations.push(
        `${path.relative(root, filePath)}:${index + 1} references ${match[0].trim()}`,
      );
    }
  }
}

if (violations.length > 0) {
  console.error(
    "Workflow, build, and publish configuration must not reference removed V1 artifact paths:",
  );
  for (const violation of violations) console.error(`  ${violation}`);
  process.exitCode = 1;
} else {
  console.log("No removed V1 artifact paths found in workflow/build configuration.");
}
