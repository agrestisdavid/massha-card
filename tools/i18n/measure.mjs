// Measure the real production pipeline with and without repeated catalog keys; never write dist/.
import { gzipSync } from "node:zlib";
import { rollup } from "rollup";
import config from "../../rollup.config.mjs";
import { bundleLocales } from "./rollup.mjs";

for (const [label, options] of [["current", {}], ["simulated packed", { simulate: true }], ["simulated keyed", { simulate: true, keyed: true }]]) {
  const plugins = config.plugins.map(plugin => plugin.name === "bundle-locales" ? bundleLocales(options) : plugin);
  const build = await rollup({ ...config, plugins });
  try {
    const { output: [chunk] } = await build.generate(config.output);
    const bytes = Buffer.from(chunk.code);
    console.log(`${label}: ${bytes.length} bytes raw, ${gzipSync(bytes).length} bytes gzip`);
  } finally {
    await build.close();
  }
}
