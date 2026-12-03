#!/usr/bin/env node
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { scenarios } from "../dev/scenarios.js";
import { withPreview } from "./browser/preview.mjs";

const defaults = { sizes: "390x844", themes: "light", tabs: "", scenario: "", page: "", query: "", state: "", lang: "de", prefix: "shot", out: "screenshots", scale: "1", stable: "0", "card-width": "", layout: "", height: "", config: "", chrome: process.env.CHROME_PATH };
const help = `Usage: npm run screenshot -- [options]
  --scenario <name>       ${Object.keys(scenarios).join(", ")}
  --page <page>           preview or components (normally inferred from scenario)
  --tabs <views>          comma-separated starting views (default: scenario or search)
  --sizes <WxH,...>       viewport sizes (default 390x844)
  --themes <names>        light, dark, mocha, latte, flat-light, flat-dark
  --card-width <px|full>  default 760px on desktop, full width on phones
  --height <fill|length>  emulate a panel view, or specify a CSS length
  --layout <mode>         auto, wide or phone
  --query <querystring>   override preview parameters (see docs/DEVELOPMENT.md)
  --config <json>         additional Lovelace card config
  --lang <HA code>        card language, e.g. de, es-419 or ar (default de)
  --scale <number>        device scale (default 1)
  --stable 1              freeze playback time and reduce motion
  --prefix <text>         filename prefix (default shot); --state adds a label
  --out <dir>             output directory (default screenshots)
  --chrome <path>         browser executable (or CHROME_PATH)
  -h, --help              show this help`;

export async function takeScreenshots(options = {}) {
  const opts = { ...defaults, ...options };
  if (opts.scenario && !Object.hasOwn(scenarios, opts.scenario)) throw new Error(`Unknown scenario: ${opts.scenario}`);
  const scenario = scenarios[opts.scenario] ?? {};
  const page = opts.page || (scenario.gallery ? "components" : "preview");
  if (!["components", "preview"].includes(page)) throw new Error("--page must be preview or components");
  const tabs = page === "components" ? [""] : (opts.tabs || scenario.tab || "search").split(",");
  const sizes = opts.sizes.split(",").map(size => {
    if (!/^[1-9]\d*x[1-9]\d*$/.test(size)) throw new Error(`Invalid size: ${size}`);
    const [width, height] = size.split("x").map(Number);
    return { width, height };
  });
  const out = resolve(opts.out);
  mkdirSync(out, { recursive: true });
  const stable = String(opts.stable) === "1";
  const files = [];
  await withPreview({ chrome: opts.chrome, stable }, async ({ open }) => {
    for (const tab of tabs) for (const theme of opts.themes.split(",")) for (const size of sizes) {
      const params = { theme, lang: opts.lang };
      if (opts.scenario) params.scenario = opts.scenario;
      if (tab) params.tab = tab;
      if (opts.config) params.config = opts.config;
      if (opts.layout) params.layout = opts.layout;
      if (opts.height) params.height = opts.height === "fill" ? "calc(100vh - 16px)" : opts.height;
      if (opts["card-width"] && opts["card-width"] !== "full") params.width = opts["card-width"];
      else if (!opts["card-width"] && !opts.layout && size.width > 600 && !scenario.gallery) params.width = "760";
      Object.assign(params, Object.fromEntries(new URLSearchParams(opts.query)));
      const label = [opts.prefix, tab, opts.state || opts.scenario, theme, `${size.width}x${size.height}`].filter(Boolean).join("-");
      if (!/^[\w.-]+$/.test(label)) throw new Error(`Invalid filename: ${label}`);
      const file = join(out, `${label}.png`);
      const target = await open({ ...size, page, params, scale: Number(opts.scale), stable });
      try { await target.shot(file); } finally { await target.close(); }
      files.push(file);
      console.log(`screenshot: ${file}`);
    }
  });
  return files;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { values } = parseArgs({ options: { ...Object.fromEntries(Object.keys(defaults).map(key => [key, { type: "string" }])), help: { type: "boolean", short: "h" } } });
    if (values.help) console.log(help);
    else await takeScreenshots(values);
  } catch (error) { console.error(`screenshot: ${error.message}`); process.exitCode = 1; }
}
