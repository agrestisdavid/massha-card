// Bundles the card into one browser ES module. Watch builds keep readable templates and source maps.
import { nodeResolve } from "@rollup/plugin-node-resolve";
import esbuild, { minify } from "rollup-plugin-esbuild";
import { readLicenseBanner } from "./tools/license-banner.mjs";
import { minifyLitTemplates } from "./tools/minify-templates.mjs";
import { bundleLocales } from "./tools/i18n/rollup.mjs";

const banner = readLicenseBanner(import.meta.dirname);
const watch = Boolean(process.env.ROLLUP_WATCH);
const esbuildOptions = { target: "es2022", legalComments: "eof" };

export default {
  input: "src/massha-card.ts",
  output: {
    file: "dist/massha-card.js",
    format: "es",
    sourcemap: watch,
    inlineDynamicImports: true,
  },
  plugins: [
    bundleLocales(),
    // Browser builds of Lit only; never the Node/SSR builds.
    nodeResolve({ browser: true }),
    // TypeScript -> JavaScript only; the template tags keep their names for the next step.
    esbuild({ ...esbuildOptions, sourceMap: watch }),
    ...(watch ? [] : [
      minifyLitTemplates(),
      minify({ target: esbuildOptions.target, sourceMap: false, legalComments: "none", banner }),
    ]),
  ],
  watch: { clearScreen: false },
};
