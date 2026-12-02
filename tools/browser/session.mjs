import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

function findBrowser(explicit) {
  const candidates = [
    explicit,
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/snap/bin/chromium",
  ].filter(Boolean);
  return candidates.find((path) => existsSync(path));
}

// Only the Node bridge authenticates to HA. Windows environment names are case-insensitive.
export function browserEnvironment(env) {
  return Object.fromEntries(Object.entries(env).filter(([key]) => key.toUpperCase() !== "HOMEASSISTANT_TOKEN"));
}

function launchBrowser(executable, { stable, hideScrollbars }) {
  const userDir = mkdtempSync(join(tmpdir(), "massha-shot-"));
  const child = spawn(
    executable,
    [
      "--headless=new",
      "--remote-debugging-port=0",
      `--user-data-dir=${userDir}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-gpu",
      ...(stable ? ["--disable-partial-raster", "--num-raster-threads=1"] : []),
      ...(hideScrollbars ? ["--hide-scrollbars"] : []),
      "--mute-audio",
      "--disable-extensions",
      "--force-color-profile=srgb",
      "about:blank",
    ],
    { stdio: ["ignore", "ignore", "pipe"], env: browserEnvironment(process.env) },
  );
  const wsUrl = new Promise((resolvePromise, reject) => {
    let buffer = "";
    const timer = setTimeout(() => reject(new Error("browser did not start (no DevTools URL)")), 20000);
    child.once("error", (error) => { clearTimeout(timer); reject(error); });
    child.stderr.on("data", (chunk) => {
      buffer += chunk.toString();
      const match = buffer.match(/DevTools listening on (ws:\/\/\S+)/);
      if (match) {
        clearTimeout(timer);
        resolvePromise(match[1]);
      }
    });
    child.once("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`browser exited early (code ${code})`));
    });
  });
  const exited = new Promise(resolve => {
    child.once("exit", resolve);
    child.once("error", resolve);
  });
  return { child, userDir, wsUrl, exited };
}

class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Set();
    this.errors = [];
    ws.addEventListener("message", (event) => {
      const msg = JSON.parse(typeof event.data === "string" ? event.data : event.data.toString());
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve: ok, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(`${msg.error.message} (${msg.error.code})`));
        else ok(msg.result);
      } else if (msg.method) {
        if (msg.method === "Runtime.exceptionThrown") this.errors.push(msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text);
        if (msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error") this.errors.push(msg.params.args.map(a => a.value ?? a.description ?? "").join(" "));
        for (const listener of this.listeners) listener(msg);
      }
    });
  }

  static async connect(url) {
    const ws = new WebSocket(url);
    await new Promise((ok, reject) => {
      ws.addEventListener("open", ok, { once: true });
      ws.addEventListener("error", () => reject(new Error(`cannot connect to ${url}`)), { once: true });
    });
    return new Cdp(ws);
  }

  send(method, params = {}, sessionId) {
    const id = this.nextId++;
    const message = { id, method, params };
    if (sessionId) message.sessionId = sessionId;
    return new Promise((ok, reject) => {
      this.pending.set(id, { resolve: ok, reject });
      this.ws.send(JSON.stringify(message));
    });
  }

  close() {
    this.ws.close();
  }
}

async function evaluate(cdp, sessionId, expression) {
  const result = await cdp.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sessionId);
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
  return result.result.value;
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

/** One isolated browser profile per run. Live preview has its own server and never uses the fixture server. */
export async function withBrowser({ chrome = process.env.CHROME_PATH, stable = false, hideScrollbars = true } = {}, run) {
  const executable = findBrowser(chrome);
  if (!executable) throw new Error("no Chrome/Edge/Chromium found; set CHROME_PATH or --chrome");
  const browser = launchBrowser(executable, { stable, hideScrollbars });
  let cdp;
  try {
    cdp = await Cdp.connect(await browser.wsUrl);
    return await run(cdp);
  } finally {
    await closeBrowser(browser, cdp);
  }
}

export async function closeBrowser(browser, cdp) {
  // Wait for Chrome's orderly shutdown: killing the parent immediately after Browser.close
  // can orphan renderers that still have files open in the profile on Windows.
  let timer;
  try {
    if (cdp) {
      const deadline = new Promise(resolve => { timer = setTimeout(resolve, 5000); });
      await Promise.race([browser.exited, deadline, cdp.send("Browser.close").then(() => browser.exited).catch(() => browser.exited)]);
      cdp.close();
    }
  } finally { clearTimeout(timer); }
  if (browser.child.exitCode === null && browser.child.signalCode === null) browser.child.kill();
  await browser.exited;
  // Profile lock release can lag behind process exit (e.g. on Windows).
  await rm(browser.userDir, { recursive: true, force: true, maxRetries: 12, retryDelay: 200 });
}

/** Open one target, apply emulation before navigation and wait for the page's explicit ready signal. */
export async function openPage(cdp, url, { width, height, stable, reducedMotion, scale = 1, onEvent, timeout = 20_000 }) {
  const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
  const send = (method, params) => cdp.send(method, params, sessionId);
  const evaluateHere = expression => evaluate(cdp, sessionId, expression);
  const listener = msg => { if (msg.sessionId === sessionId) onEvent?.(msg); };
  cdp.listeners.add(listener);
  const close = async () => {
    cdp.listeners.delete(listener);
    await cdp.send("Target.closeTarget", { targetId }).catch(() => {});
  };
  const metrics = (width, height) => send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: scale, mobile: width < 600 });
  const started = Date.now();
  try {
    for (const domain of (onEvent ? ["Page", "Runtime", "Network", "Log"] : ["Page", "Runtime"])) await send(domain + ".enable");
    await metrics(width, height);
    if (stable) {
      // Freeze wall time, not timers: network and rendering must still settle.
      await send("Page.addScriptToEvaluateOnNewDocument", { source: `
        const epoch = 1700000000000;
        Date = new Proxy(Date, {
          construct: (target, args, ctor) => Reflect.construct(target, args.length ? args : [epoch], ctor),
          apply: (target) => new target(epoch).toString(),
          get: (target, key) => key === "now" ? () => epoch : target[key],
        });
      ` });
    }
    if (stable || reducedMotion) await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
    await send("Page.navigate", { url });
    for (;;) {
      const status = await evaluateHere("({ ready: window.__masshaReady, error: window.__masshaError })").catch(() => ({}));
      if (status.error) throw new Error(status.error);
      if (status.ready) break;
      if (Date.now() - started > timeout) throw new Error("preview did not become ready");
      await sleep(100);
    }
    await sleep(150);
    return { send, eval: evaluateHere, close, readyMs: Date.now() - started,
      async shot(file) {
        const { data } = await send("Page.captureScreenshot", { format: "png" });
        writeFileSync(file, Buffer.from(data, "base64"));
      },
      async resize(w, h) {
        await metrics(w, h);
        await evaluateHere("new Promise(r => { let n = 0; const f = () => ++n < 6 ? requestAnimationFrame(f) : r(); requestAnimationFrame(f); })");
      },
      mouse: (x, y) => send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y }),
      async key(key) {
        for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key, code: key, windowsVirtualKeyCode: { Tab: 9, Escape: 27 }[key] });
      },
    };
  } catch (error) {
    await close();
    throw error;
  }
}
