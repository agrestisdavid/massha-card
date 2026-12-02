#!/usr/bin/env node
// Prints the contrast values of the theme-derived card colors for every preview theme
// (dev/themes.js) as a Markdown table. Not a test. Run: node tools/contrast-report.ts
// Optional: --surface 6 --rail 16 --chip 20 --tab 18 to try other shares.

import { CHIP_TINT_PCT, RAIL_TEXT_PCT, SURFACE_TEXT_PCT, TAB_TINT_PCT } from "../src/components/styles.ts";
import { fromVars, themeContrast, type Shares } from "../test/components/contrast.ts";

// dev/themes.js is plain JavaScript (preview only).
const themesModule = "../dev/themes.js";
const { THEMES } = (await import(themesModule)) as { THEMES: Record<string, { vars: Record<string, string> }> };

function arg(name: string, fallback: number): number {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? Number(process.argv[i + 1]) : fallback;
}

const shares: Shares = {
  surfaceText: arg("surface", SURFACE_TEXT_PCT),
  railText: arg("rail", RAIL_TEXT_PCT),
  chipTint: arg("chip", CHIP_TINT_PCT),
  tabTint: arg("tab", TAB_TINT_PCT),
};

const f = (n: number) => n.toFixed(2);
console.log(`Shares: surface ${shares.surfaceText} %, rail ${shares.railText} %, chip tint ${shares.chipTint} %, tab tint ${shares.tabTint} %\n`);
console.log(
  "| Theme | Surface/card (old) | Text/surface | Secondary/surface | Rail/card (old) | Chip text/tint (old 62%) | Filled chip | Tab label/pill | Pill/card | Primary as text |",
);
console.log("|---|---|---|---|---|---|---|---|---|---|");
for (const [key, theme] of Object.entries(THEMES)) {
  const c = themeContrast(fromVars(theme.vars), shares);
  console.log(
    `| ${key} | ${f(c.surfaceToCard)} (${f(c.oldSurfaceToCard)}) | ${f(c.primaryTextOnSurface)} | ${f(c.secondaryTextOnSurface)} | ${f(c.railToCard)} (${f(c.oldRailToCard)}) | ${f(c.chipTextOnTint)} (${f(c.oldChipText)}) | ${f(c.chipFilledText)} | ${f(c.tabLabelOnPill)} | ${f(c.tabPillToCard)} | ${f(c.primaryAsTextOnCard)} |`,
  );
}
