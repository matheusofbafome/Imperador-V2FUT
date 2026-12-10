import type { IncomingMessage, ServerResponse } from "node:http";
import { readFile, realpath, stat } from "node:fs/promises";
import { extname, isAbsolute, relative, resolve, sep } from "node:path";

const types: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};
/** Serves the built cockpit from the same origin. API/auth routes retain their own handlers. */
export function createFrontendHandler(directory: string) {
  const root = resolve(directory);
  return async (
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<boolean> => {
    if (req.method !== "GET" && req.method !== "HEAD") return false;
    let pathname: string;
    try {
      pathname = decodeURIComponent((req.url ?? "/").split("?")[0]);
    } catch {
      res.writeHead(400);
      res.end();
      return true;
    }
    if (
      pathname.startsWith("/api/") ||
      pathname === "/api" ||
      pathname.startsWith("/.well-known/") ||
      pathname.startsWith("/oauth/")
    )
      return false;
    if (
      pathname.includes("\0") ||
      pathname.includes("\\") ||
      pathname.split("/").some((s) => s === ".." || s.startsWith("."))
    ) {
      res.writeHead(404);
      res.end();
      return true;
    }
    const asset = extname(pathname) !== "";
    let target = resolve(root, "." + pathname);
    const inside = (p: string) => {
      const rel = relative(root, p);
      return rel !== ".." && !rel.startsWith(".." + sep) && !isAbsolute(rel);
    };
    if (!inside(target)) {
      res.writeHead(404);
      res.end();
      return true;
    }
    try {
      const info = await stat(target).catch(() => null);
      if (!info?.isFile()) {
        if (asset) {
          res.writeHead(404);
          res.end();
          return true;
        }
        target = resolve(root, "index.html");
      }
      const canonical = await realpath(target);
      const canonicalRoot = await realpath(root);
      const rel = relative(canonicalRoot, canonical);
      if (rel === ".." || rel.startsWith(".." + sep) || isAbsolute(rel)) {
        res.writeHead(404);
        res.end();
        return true;
      }
      const content = await readFile(canonical);
      const headers = {
        "Content-Type": types[extname(target)] ?? "application/octet-stream",
        "Content-Length": String(content.byteLength),
        "Cache-Control":
          extname(target) === ".html"
            ? "no-cache"
            : pathname.startsWith("/assets/")
              ? "public, max-age=31536000, immutable"
              : "public, max-age=3600",
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "DENY",
      };
      res.writeHead(200, headers);
      res.end(req.method === "HEAD" ? undefined : content);
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        res.writeHead(503, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("Interface indisponível. Execute o build do cockpit.");
        return true;
      }
      throw error;
    }
  };
}
