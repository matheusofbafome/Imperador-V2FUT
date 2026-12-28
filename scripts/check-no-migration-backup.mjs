import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sourceRoots = [
  "artifacts/api-server",
  "artifacts/imperador-cockpit",
];
const sourceExtensions = new Set([".js", ".jsx", ".mjs", ".cjs", ".ts", ".tsx"]);
const ignoredDirectories = new Set([
  ".test-dist",
  "coverage",
  "dist",
  "node_modules",
]);
const forbiddenPath = /(?:^|\/)\.migration-backup(?:\/|$)/;
const violations = [];

async function collectSourceFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    const absolutePath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      if (!ignoredDirectories.has(entry.name)) {
        files.push(...(await collectSourceFiles(absolutePath)));
      }
    } else if (entry.isFile() && sourceExtensions.has(path.extname(entry.name))) {
      files.push(absolutePath);
    }
  }

  return files;
}

function recordIfForbidden(moduleSpecifier, sourceFile, node) {
  if (
    ts.isStringLiteralLike(moduleSpecifier) &&
    forbiddenPath.test(moduleSpecifier.text.replaceAll("\\", "/"))
  ) {
    const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart());
    violations.push(
      `${path.relative(root, sourceFile.fileName)}:${line + 1} imports ${moduleSpecifier.text}`,
    );
  }
}

for (const relativeRoot of sourceRoots) {
  const directory = path.join(root, relativeRoot);
  for (const filePath of await collectSourceFiles(directory)) {
    const contents = await readFile(filePath, "utf8");
    const scriptKind = filePath.endsWith(".tsx")
      ? ts.ScriptKind.TSX
      : filePath.endsWith(".jsx")
        ? ts.ScriptKind.JSX
        : filePath.endsWith(".js") ||
            filePath.endsWith(".mjs") ||
            filePath.endsWith(".cjs")
          ? ts.ScriptKind.JS
          : ts.ScriptKind.TS;
    const sourceFile = ts.createSourceFile(
      filePath,
      contents,
      ts.ScriptTarget.Latest,
      true,
      scriptKind,
    );

    function visit(node) {
      if (
        (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
        node.moduleSpecifier
      ) {
        recordIfForbidden(node.moduleSpecifier, sourceFile, node);
      } else if (
        ts.isImportEqualsDeclaration(node) &&
        ts.isExternalModuleReference(node.moduleReference) &&
        node.moduleReference.expression
      ) {
        recordIfForbidden(node.moduleReference.expression, sourceFile, node);
      } else if (ts.isCallExpression(node)) {
        if (node.expression.kind === ts.SyntaxKind.ImportKeyword) {
          recordIfForbidden(node.arguments[0], sourceFile, node);
        } else if (
          ts.isIdentifier(node.expression) &&
          node.expression.text === "require"
        ) {
          recordIfForbidden(node.arguments[0], sourceFile, node);
        }
      }

      ts.forEachChild(node, visit);
    }

    visit(sourceFile);
  }
}

if (violations.length > 0) {
  console.error("Imports from the removed .migration-backup folder are not allowed:");
  for (const violation of violations) console.error(`  ${violation}`);
  process.exitCode = 1;
} else {
  console.log("No imports from the removed .migration-backup folder found.");
}
