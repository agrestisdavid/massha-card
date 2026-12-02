#!/usr/bin/env node
// Tiny static server for the preview (no dependencies).
// Serves only dev/, dist/, test/fixtures/, the mdi icon module and src/*.ts (type-stripped
// on the fly with esbuild, for pure helpers without bare imports such as "lit").
//
// Usage: node dev/server.mjs [--port 5173] [--host 127.0.0.1]

import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const ALLOWED = ["dev/", "dist/", "test/fixtures/", "node_modules/@mdi/js/", "src/"];
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".map": "application/json; charset=utf-8",
  ".ts": "text/javascript; charset=utf-8",
};

let esbuild;
async function transpile(file) {
  esbuild ??= await import("esbuild");
  const result = await esbuild.transform(readFileSync(file, "utf8"), { loader: "ts", format: "esm", target: "es2022", sourcefile: file });
  return result.code;
}

async function handler(req, res) {
  const url = new URL(req.url ?? "/", "http://localhost");
  let path = decodeURIComponent(url.pathname).replace(/^\/+/, "");
  if (path === "" || path === "dev" || path === "dev/") {
    res.writeHead(302, { Location: `/dev/preview.html${url.search}` });
    res.end();
    return;
  }
  path = normalize(path).replaceAll("\\", "/");
  if (path === "dev/hold-image") {
    // Never answers (preview cover=loading): an image that stays in its loading state.
    const timer = setTimeout(() => {
      res.writeHead(404);
      res.end();
    }, 120_000);
    timer.unref();
    req.on("close", () => clearTimeout(timer));
    return;
  }
  const file = resolve(ROOT, path);
  const allowed = ALLOWED.some((prefix) => path.startsWith(prefix)) && (file + sep).startsWith(ROOT + sep);
  if (!allowed || !existsSync(file) || !statSync(file).isFile()) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("not found");
    return;
  }
  const headers = { "Content-Type": TYPES[extname(file)] ?? "application/octet-stream", "Cache-Control": "no-store" };
  if (extname(file) === ".ts") {
    try {
      const code = await transpile(file);
      res.writeHead(200, headers);
      res.end(code);
    } catch (err) {
      res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
      res.end(String(err));
    }
    return;
  }
  res.writeHead(200, headers);
  createReadStream(file).pipe(res);
}

/** Starts the server. Port 0 picks a free port. */
export function startServer({ port = 5173, host = "127.0.0.1" } = {}) {
  return new Promise((resolvePromise, reject) => {
    const server = createServer((req, res) => {
      handler(req, res).catch((err) => {
        res.writeHead(500);
        res.end(String(err));
      });
    });
    server.once("error", reject);
    server.listen(port, host, () => {
      const address = server.address();
      const actualPort = typeof address === "object" && address ? address.port : port;
      resolvePromise({ server, url: `http://${host}:${actualPort}` });
    });
  });
}

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { url } = await startServer({ port: Number(arg("port", 5173)), host: arg("host", "127.0.0.1") });
  if (!existsSync(join(ROOT, "dist", "massha-card.js"))) console.warn("dist/massha-card.js missing: run npm run build");
  console.log(`massha-card preview:    ${url}/dev/preview.html`);
  console.log(`component gallery:      ${url}/dev/components.html`);
  console.log("Parameters and named scenarios: docs/DEVELOPMENT.md");
}
