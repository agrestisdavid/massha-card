#!/usr/bin/env node
// Live preview: the built card with real, read-only Home Assistant data.
//
// The Node process holds the only connection to Home Assistant (long-lived token from
// HOMEASSISTANT_TOKEN). The browser talks to this server only:
//   GET  /live/                    page (tools/live-preview/page/)
//   GET  /live/api/snapshot        states, entities, devices, language, theme names
//   GET  /live/api/events          server-sent events: states / entities / devices / status
//   GET  /live/api/theme           CSS variables of a HA theme (?name=&mode=light|dark)
//   GET  /live/api/calls           call log (?since=<seq>)
//   POST /live/api/service         hass.callService  -> allowlist (policy.mjs) -> HA
//   POST /live/api/ws              hass.callWS       -> allowlist (policy.mjs) -> HA
//   GET  /api/…, /local/…, …       relative HA URLs (images), forwarded without credentials
// Outgoing bridge text is scrubbed for the token; image bodies pass through unchanged. Binds to 127.0.0.1; another
// address only with --allow-remote (the page shows real HA data to whoever reaches it).
//
// Usage: node tools/live-preview/server.mjs [--port 5174] [--host 127.0.0.1 [--allow-remote]]
//          [--ha-url <url>] [--config <file>|none] [--lang de] [--log-dir <dir>]

import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { hostname as osHostname, networkInterfaces, tmpdir } from "node:os";
import { extname, join, resolve } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";
import { LiveBridge } from "./bridge.mjs";
import { connectHa } from "./ha-client.mjs";
import { checkProxyRequest } from "./policy.mjs";
import { createScrubber, safeJson } from "../lib/redact.mjs";

import { makePrivateDirectory, privateOutputDirectory, writePrivateFile } from "../lib/private-output.mjs";
import { deployConfigFile, envValue, insecureTokenWarning, isLoopbackHost, loadDeployConfig, normalizeHaUrl, UsageError } from "../lib/args.mjs";

export { isLoopbackHost };
const ROOT = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const PAGE_DIR = resolve(fileURLToPath(new URL("./page/", import.meta.url)));
export const DEFAULT_PORT = 5174;
/** Default folder for private output (logs, screenshots, reports); never inside the repo. */
export const PRIVATE_DIR = join(tmpdir(), process.getuid ? `massha-live-${process.getuid()}` : "massha-live");

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
};

/** Files of the repo the page may load (read-only reuse of the dev shims and themes). */
const STATIC_FILES = {
  "/live/": join(PAGE_DIR, "index.html"),
  "/live/index.html": join(PAGE_DIR, "index.html"),
  "/live/navigation.js": join(PAGE_DIR, "navigation.js"),
  "/live/live.js": join(PAGE_DIR, "live.js"),
  "/dist/massha-card.js": join(ROOT, "dist", "massha-card.js"),
  "/dev/shims.js": join(ROOT, "dev", "shims.js"),
  "/dev/themes.js": join(ROOT, "dev", "themes.js"),
  "/node_modules/@mdi/js/mdi.js": join(ROOT, "node_modules", "@mdi", "js", "mdi.js"),
};

/**
 * Refuses a bind address outside loopback unless remote access is asked for explicitly:
 * the page answers with real Home Assistant data (players, registry, library, queue) and
 * the Host check is no access control.
 */
export function assertBindAllowed(host, allowRemote = false) {
  if (isLoopbackHost(host) || allowRemote) return;
  throw new Error(
    `--host ${host} is not a loopback address. Everyone who reaches it sees your Home Assistant data through this preview. ` +
      "Add --allow-remote to do this on purpose.",
  );
}

/** Warning printed when the preview is reachable from other machines. */
export function remoteWarning(host, port) {
  return (
    `WARNING: the live preview listens on ${host}:${port}. Anyone who can reach this address sees your ` +
    "Home Assistant players, registry and library through it (read-only, without a login). Stop it when you are done."
  );
}

/** Host header values the server answers (no DNS rebinding): loopback, plus the bind address(es) with remote access. */
export function allowedHostHeaders(host, port, allowRemote = false, interfaces = networkInterfaces(), machine = osHostname()) {
  const names = new Set(["127.0.0.1", "localhost", "[::1]"]);
  if (allowRemote && !isLoopbackHost(host)) {
    const wildcard = host === "0.0.0.0" || host === "::" || host === "[::]";
    if (!wildcard) names.add(host.includes(":") && !host.startsWith("[") ? `[${host}]` : host);
    else {
      names.add(machine.toLowerCase());
      for (const list of Object.values(interfaces ?? {})) {
        for (const info of list ?? []) {
          if (info.family === "IPv4" || info.family === 4) names.add(info.address);
          else if (!info.address.startsWith("fe80")) names.add(`[${info.address}]`);
        }
      }
    }
  }
  return [...names].map((name) => `${name.toLowerCase()}:${port}`);
}

const IMAGE_TYPES = new Set(["image/png", "image/apng", "image/jpeg", "image/gif", "image/webp", "image/avif", "image/bmp", "image/x-icon", "image/vnd.microsoft.icon"]);
const IMAGE_METADATA = ["content-length", "etag", "last-modified", "expires"];
const MAX_BODY = 256 * 1024;

function readBody(req) {
  return new Promise((resolvePromise, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(Object.assign(new Error("request body too large"), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolvePromise(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

/**
 * Starts the HTTP server around a started LiveBridge.
 * @param {object} options
 * @param {LiveBridge} options.bridge
 * @param {string} options.haUrl          base URL for forwarded relative HA URLs
 * @param {string[]} [options.secrets]    strings scrubbed from every outgoing body (the token)
 * @param {typeof fetch} [options.fetchImpl]
 */
export function startHttpServer({ bridge, haUrl, secrets = [], port = DEFAULT_PORT, host = "127.0.0.1", allowRemote = false, fetchImpl = globalThis.fetch }) {
  assertBindAllowed(host, allowRemote);
  const scrub = createScrubber(secrets);
  const haBase = new URL(haUrl);
  const sseClients = new Set();
  let actualPort = port;
  let hostHeaders = allowedHostHeaders(host, port, allowRemote);

  const send = (res, status, value, extraHeaders = {}) => {
    const body = safeJson(value, scrub);
    res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...extraHeaders });
    res.end(body);
  };
  const text = (res, status, message) => {
    res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
    res.end(scrub(message));
  };

  const unsubscribe = bridge.subscribe((name, data) => {
    const frame = `event: ${name}\ndata: ${safeJson(data, scrub)}\n\n`;
    for (const res of sseClients) res.write(frame);
  });
  const keepAlive = setInterval(() => {
    for (const res of sseClients) res.write(": keep-alive\n\n");
  }, 15000);
  keepAlive.unref?.();

  /** Only the local origin may talk to the bridge (no DNS rebinding, no foreign pages). */
  function hostAllowed(req) {
    const value = String(req.headers.host ?? "").toLowerCase();
    const portSuffix = `:${actualPort}`;
    return hostHeaders.includes(value) || (value.endsWith(portSuffix) && isLoopbackHost(value.slice(0, -portSuffix.length)) && !value.startsWith("::"));
  }

  async function proxy(req, res, url) {
    const path = url.pathname;
    const check = checkProxyRequest(req.method, `${path}${url.search}`);
    if (!check.allowed) {
      bridge.recordProxy({ label: `proxy ${path}`, allowed: false, ok: false, reason: check.reason });
      text(res, 404, "not found");
      return;
    }
    const target = new URL(`${path}${url.search}`, haBase);
    if (target.origin !== haBase.origin) {
      text(res, 404, "not found");
      return;
    }
    const started = performance.now();
    try {
      // No Authorization header and no cookies: relative HA image URLs carry their own
      // short-lived access token (`?token=` of the state), like in the HA frontend.
      const upstream = await fetchImpl(target, {
        method: req.method,
        headers: { Accept: String(req.headers.accept ?? "*/*") },
        redirect: "manual",
        signal: AbortSignal.timeout(20000),
      });
      const ms = Math.round(performance.now() - started);
      const type = upstream.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase();
      const ok = upstream.ok && IMAGE_TYPES.has(type) && scrub(type) === type;
      bridge.recordProxy({ label: `proxy ${path}`, allowed: true, ok, status: upstream.status, ms });
      res.setHeader("X-Content-Type-Options", "nosniff");
      if (!ok) {
        await upstream.body?.cancel();
        text(res, 502, "upstream did not return a supported image");
        return;
      }
      // Never cache private images or pass through cookies, redirects or credential-bearing metadata.
      const headers = { "cache-control": "no-store", "content-type": type };
      for (const name of IMAGE_METADATA) {
        const value = upstream.headers.get(name);
        if (name === "content-length" && (upstream.headers.has("content-encoding") || !/^\d+$/.test(value ?? ""))) continue;
        if (value && scrub(value) === value) headers[name] = value;
      }
      res.writeHead(upstream.status, headers);
      if (upstream.body && req.method !== "HEAD") await pipeline(Readable.fromWeb(upstream.body), res);
      else {
        await upstream.body?.cancel();
        res.end();
      }
    } catch (err) {
      const ms = Math.round(performance.now() - started);
      bridge.recordProxy({ label: `proxy ${path}`, allowed: true, ok: false, ms, error: scrub(err?.message ?? String(err)) });
      if (!res.headersSent) text(res, 502, "upstream error");
      else res.destroy();
    }
  }

  async function handler(req, res) {
    if (!hostAllowed(req)) {
      text(res, 421, "misdirected request");
      return;
    }
    const url = new URL(req.url ?? "/", "http://localhost");
    const path = url.pathname;

    if (req.method === "POST") {
      if (!/^application\/json\b/i.test(String(req.headers["content-type"] ?? ""))) {
        text(res, 415, "JSON only");
        return;
      }
      let body;
      try {
        body = JSON.parse(await readBody(req));
      } catch (err) {
        send(res, err?.status ?? 400, { error: { code: "bad_request", message: "invalid JSON body" } });
        return;
      }
      let outcome;
      if (path === "/live/api/service") outcome = await bridge.callService(body);
      else if (path === "/live/api/ws") outcome = await bridge.callWs(body);
      else {
        text(res, 404, "not found");
        return;
      }
      const status = outcome.error?.code === "live_preview_blocked" ? 403 : 200;
      send(res, status, outcome);
      return;
    }

    if (path === "/favicon.ico") {
      res.writeHead(204, { "Cache-Control": "max-age=86400" });
      res.end();
      return;
    }
    if (req.method === "GET" && path === "/") {
      res.writeHead(302, { Location: scrub(`/live/${url.search}`) });
      res.end();
      return;
    }
    if (req.method === "GET" && path === "/live/api/snapshot") {
      send(res, 200, bridge.snapshot());
      return;
    }
    if (req.method === "GET" && path === "/live/api/theme") {
      const theme = bridge.theme(url.searchParams.get("name") ?? "", url.searchParams.get("mode") ?? "light");
      if (theme) send(res, 200, theme);
      else send(res, 404, { error: { code: "unknown_theme", message: "unknown theme" } });
      return;
    }
    if (req.method === "GET" && path === "/live/api/calls") {
      const since = Number(url.searchParams.get("since") ?? 0) || 0;
      send(res, 200, { seq: bridge.seq, entries: bridge.log.filter((e) => e.seq > since) });
      return;
    }
    if (req.method === "GET" && path === "/live/api/events") {
      res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-store", Connection: "keep-alive" });
      res.write(`event: status\ndata: ${safeJson({ connected: bridge.connected }, scrub)}\n\n`);
      sseClients.add(res);
      req.on("close", () => sseClients.delete(res));
      return;
    }
    if ((req.method === "GET" || req.method === "HEAD") && Object.hasOwn(STATIC_FILES, path)) {
      const file = STATIC_FILES[path];
      if (!existsSync(file) || !statSync(file).isFile()) {
        text(res, 404, path.startsWith("/dist/") ? "dist/massha-card.js missing: run npm run build" : "not found");
        return;
      }
      res.writeHead(200, { "Content-Type": TYPES[extname(file)] ?? "application/octet-stream", "Cache-Control": "no-store" });
      if (req.method === "HEAD") res.end();
      else createReadStream(file).pipe(res);
      return;
    }
    if (path.startsWith("/live/")) {
      text(res, 404, "not found");
      return;
    }
    await proxy(req, res, url);
  }

  return new Promise((resolvePromise, reject) => {
    const server = createServer((req, res) => {
      handler(req, res).catch((err) => {
        if (!res.headersSent) text(res, 500, `internal error: ${err?.message ?? err}`);
        else res.end();
      });
    });
    server.once("error", reject);
    const bindHost = host.toLowerCase() === "localhost" ? "127.0.0.1" : host.replace(/^\[(.*:.*)\]$/, "$1");
    server.listen(port, bindHost, () => {
      const address = server.address();
      actualPort = typeof address === "object" && address ? address.port : port;
      hostHeaders = allowedHostHeaders(host, actualPort, allowRemote);
      const close = () =>
        new Promise((done) => {
          unsubscribe();
          clearInterval(keepAlive);
          for (const res of sseClients) res.end();
          sseClients.clear();
          server.close(() => done());
          server.closeAllConnections?.();
        });
      resolvePromise({ server, url: `http://${bindHost.includes(":") ? `[${bindHost}]` : bindHost}:${actualPort}`, close });
    });
  });
}

export function resolveHaUrl(explicit, env = process.env, configOption, readConfig = loadDeployConfig) {
  const config = deployConfigFile(configOption, env);
  const raw = explicit ?? envValue(env, "MASSHA_HA_URL") ?? envValue(env, "HOMEASSISTANT_URL") ?? (config && readConfig(config).haUrl);
  if (raw == null) throw new UsageError('No Home Assistant URL: pass --ha-url, set MASSHA_HA_URL or HOMEASSISTANT_URL, or set "haUrl" in deploy.config.json (--config or MASSHA_DEPLOY_CONFIG).');
  return normalizeHaUrl(raw);
}

/**
 * Connects to Home Assistant with HOMEASSISTANT_TOKEN, starts the bridge and the server.
 * Resolves with { url, bridge, close() }. Call log lines go to `<logDir>/calls.jsonl`.
 */
export async function startLivePreview({ haUrl, config, token = process.env.HOMEASSISTANT_TOKEN, port = DEFAULT_PORT, host = "127.0.0.1", allowRemote = false, language, logDir, quiet = false } = {}, { connect = connectHa, warn = console.warn, env = process.env } = {}) {
  assertBindAllowed(host, allowRemote);
  const resolvedUrl = resolveHaUrl(haUrl, env, config);
  const scrub = createScrubber([token]);
  const dir = logDir && privateOutputDirectory(logDir, "--log-dir");
  if (dir && scrub(dir) !== dir) throw new UsageError("The output path contains the access token; choose another directory.");
  if (dir) makePrivateDirectory(dir);
  const logFile = dir ? join(dir, "calls.jsonl") : undefined;
  const insecure = insecureTokenWarning(resolvedUrl);
  if (insecure) warn(scrub(`Warning: ${insecure}`));
  const ha = await connect({ haUrl: resolvedUrl, token });
  const bridge = new LiveBridge({
    scrub,
    ha,
    language,
    onLog: (entry) => {
      if (logFile) writePrivateFile(logFile, `${safeJson(entry, scrub)}\n`, { append: true });
      if (!quiet) {
        const status = entry.allowed === false ? `BLOCKED (${entry.reason})` : entry.ok ? `ok ${entry.ms ?? "?"} ms` : `error ${entry.error?.code ?? entry.status ?? ""}`;
        console.log(scrub(`[live] ${entry.label}: ${status}`));
      }
    },
  });
  await bridge.start();
  ha.onClose(() => {
    bridge.setConnected(false);
    if (!quiet) console.error("[live] connection to Home Assistant lost; restart the server");
  });
  const http = await startHttpServer({ bridge, haUrl: resolvedUrl, secrets: [token], port, host, allowRemote });
  return {
    url: http.url,
    bridge,
    haVersion: ha.haVersion,
    async close() {
      await bridge.stop();
      await http.close();
      ha.close();
    },
  };
}

const HELP = `Usage: npm run live -- [options]
  --host <address>      bind address (default: 127.0.0.1)
  --port <number>       local port (default: 5174)
  --allow-remote        explicitly allow non-loopback clients to see private data
  --ha-url <url>        HA URL (else MASSHA_HA_URL, HOMEASSISTANT_URL, or haUrl in config)
  --config <file>       deploy config (else MASSHA_DEPLOY_CONFIG or deploy.config.json); none skips it
  --lang <de|en>        card language (default: HA language)
  --log-dir <dir>       private calls.jsonl directory (default: private massha-live folder under OS temp)
  -h, --help            show this help

Credentials: HOMEASSISTANT_TOKEN, read only by the Node bridge.`;

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const scrub = createScrubber([process.env.HOMEASSISTANT_TOKEN]);
  try {
    const { values } = parseArgs({ options: {
      host: { type: "string", default: "127.0.0.1" }, port: { type: "string", default: String(DEFAULT_PORT) },
      "ha-url": { type: "string" }, config: { type: "string" }, lang: { type: "string" }, "log-dir": { type: "string", default: join(PRIVATE_DIR, "server") },
      "allow-remote": { type: "boolean" }, help: { type: "boolean", short: "h" },
    } });
    if (values.help) { console.log(HELP); process.exit(0); }
    if (!existsSync(join(ROOT, "dist", "massha-card.js"))) console.warn("dist/massha-card.js missing: run npm run build");
    const { host, "log-dir": logDir, "allow-remote": allowRemote } = values;
    assertBindAllowed(host, allowRemote);
    const live = await startLivePreview({
      haUrl: values["ha-url"], config: values.config,
      port: Number(values.port),
      host,
      allowRemote,
      language: values.lang,
      logDir,
    });
    if (!isLoopbackHost(host)) console.warn(scrub(remoteWarning(host, new URL(live.url).port)));
    console.log(scrub(`massha-card live preview (HA ${live.haVersion ?? "?"}, read-only): ${live.url}/live/`));
    console.log("Parameters: ?theme=<HA theme>:light|dark|ha:light|ha:dark &lang=de|en &tab=… &panel=speakers &player=media_player.… &width=… &shot=1");
    console.log(scrub(`Call log (private): ${join(logDir, "calls.jsonl")}`));
    const stop = async () => {
      await live.close();
      process.exit(0);
    };
    process.on("SIGINT", stop);
    process.on("SIGTERM", stop);
  } catch (err) {
    console.error(scrub(`live preview: ${err?.message ?? err}`));
    process.exitCode = err instanceof UsageError ? 2 : 1;
  }
}

