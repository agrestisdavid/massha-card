#!/usr/bin/env node
// Color rule check: no fixed color values in src/ and dist/massha-card.js.
// Only theme-derived colors are allowed.
//
// Usage: node tools/check-colors.mjs [paths...]
//   Without paths it scans src/ and dist/massha-card.js. Exit code 1 on findings.

import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { extname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));

/** CSS named colors; transparent, currentColor and inherit are allowed. */
const CSS_NAMED = [
  "aliceblue", "antiquewhite", "aqua", "aquamarine", "azure", "beige", "bisque", "black", "blanchedalmond",
  "blue", "blueviolet", "brown", "burlywood", "cadetblue", "chartreuse", "chocolate", "coral", "cornflowerblue",
  "cornsilk", "crimson", "cyan", "darkblue", "darkcyan", "darkgoldenrod", "darkgray", "darkgreen", "darkgrey",
  "darkkhaki", "darkmagenta", "darkolivegreen", "darkorange", "darkorchid", "darkred", "darksalmon",
  "darkseagreen", "darkslateblue", "darkslategray", "darkslategrey", "darkturquoise", "darkviolet", "deeppink",
  "deepskyblue", "dimgray", "dimgrey", "dodgerblue", "firebrick", "floralwhite", "forestgreen", "fuchsia",
  "gainsboro", "ghostwhite", "gold", "goldenrod", "gray", "green", "greenyellow", "grey", "honeydew", "hotpink",
  "indianred", "indigo", "ivory", "khaki", "lavender", "lavenderblush", "lawngreen", "lemonchiffon", "lightblue",
  "lightcoral", "lightcyan", "lightgoldenrodyellow", "lightgray", "lightgreen", "lightgrey", "lightpink",
  "lightsalmon", "lightseagreen", "lightskyblue", "lightslategray", "lightslategrey", "lightsteelblue",
  "lightyellow", "lime", "limegreen", "linen", "magenta", "maroon", "mediumaquamarine", "mediumblue",
  "mediumorchid", "mediumpurple", "mediumseagreen", "mediumslateblue", "mediumspringgreen", "mediumturquoise",
  "mediumvioletred", "midnightblue", "mintcream", "mistyrose", "moccasin", "navajowhite", "navy", "oldlace",
  "olive", "olivedrab", "orange", "orangered", "orchid", "palegoldenrod", "palegreen", "paleturquoise",
  "palevioletred", "papayawhip", "peachpuff", "peru", "pink", "plum", "powderblue", "purple", "rebeccapurple",
  "red", "rosybrown", "royalblue", "saddlebrown", "salmon", "sandybrown", "seagreen", "seashell", "sienna",
  "silver", "skyblue", "slateblue", "slategray", "slategrey", "snow", "springgreen", "steelblue", "tan", "teal",
  "thistle", "tomato", "turquoise", "violet", "wheat", "white", "whitesmoke", "yellow", "yellowgreen",
];

// Unlike CSS named colors, system colors can be ordinary UI words outside CSS.
const SYSTEM_COLORS = [
  "canvas", "canvastext", "linktext", "visitedtext", "activetext", "buttonface", "buttontext", "buttonborder",
  "field", "fieldtext", "highlight", "highlighttext", "selecteditem", "selecteditemtext", "mark", "marktext",
  "graytext", "accentcolor", "accentcolortext",
];

/**
 * Deprecated CSS system colors that are not ordinary words ("background", "menu", "window" and
 * "scrollbar" are left out: they occur as plain words, e.g. in transitions or roles).
 */
const DEPRECATED_SYSTEM_COLORS = [
  "activeborder", "activecaption", "appworkspace", "buttonhighlight", "buttonshadow", "captiontext",
  "inactiveborder", "inactivecaption", "inactivecaptiontext", "infobackground", "infotext", "menutext",
  "threeddarkshadow", "threedface", "threedhighlight", "threedlightshadow", "threedshadow", "windowframe",
  "windowtext",
];

const NAMED_SET = new Set([...CSS_NAMED, ...SYSTEM_COLORS, ...DEPRECATED_SYSTEM_COLORS]);

/** Properties whose values carry colors, with optional vendor prefix and quotes (JS object keys). */
const COLOR_PROPERTY = new RegExp(
  String.raw`(?:^|[\s;{(,"'` + "`" + String.raw`])["']?((?:--[\w-]+)|(?:-(?:webkit|moz|ms|o)-)?(?:(?:background|border|outline|text-decoration|text-emphasis|text-stroke|text-fill|tap-highlight|column-rule|caret|accent|fill|stroke|stop|flood|lighting|scrollbar|mask|shape-outside|list-style-image)[\w-]*|color|box-shadow|text-shadow|filter|backdrop-filter))["']?\s*:\s*([^;{}` + "`" + String.raw`]*)`,
  "gi",
);

const RULES = [
  { id: "hex", re: /(?<![\w$&.\\/#-])#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![\w$-])/gi },
  // URL-encoded "#" in data URIs, e.g. fill='%23ff0000'.
  { id: "hex-url", re: /%23(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![0-9a-f])/gi },
  { id: "color-function", re: /(?<![\w$-])(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|contrast-color|device-cmyk)\(/gi },
];

/** SVG/HTML presentation attributes: <path fill="white">, <stop stop-color=black>. */
const COLOR_ATTRIBUTE = /(?<![\w$.-])(fill|stroke|color|bgcolor|stop-color|flood-color|lighting-color)\s*=\s*\\?["']?\s*([a-z]+)/gi;
/** Assignments to an element style: el.style.background = "black", el.style["color"] = …. */
const STYLE_ASSIGNMENT = /\.style(?:\.[\w$]+|\[\s*(["'`])[^"'`]*\1\s*\])\s*=\s*(["'`])([^"'`]*)\2/g;
/** el.style.setProperty("--x", "red"). */
const SET_PROPERTY = /setProperty\(\s*(["'`])[^"'`]*\1\s*,\s*(["'`])([^"'`]*)\2/g;
/** A string literal that is exactly a CSS named color (e.g. a constant used in css`…`). */
const QUOTED_NAMED = new RegExp(`(["'\`])(${CSS_NAMED.join("|")})\\1`, "gi");
/** SVG data URIs: decoded and scanned again (fill='white' hides as fill%3D%27white%27). */
const SVG_DATA_URI = /data:image\/svg\+xml[^"'`)\s]*/gi;

/** Removes var(--name) names so variable names like --light-blue never count as colors. */
function stripVarNames(value) {
  return value.replace(/var\(\s*--[\w-]+/g, "var(");
}

function namedColorIn(value) {
  for (const word of stripVarNames(value).matchAll(/(?<![\w$-])[a-z]+(?![\w$-])/gi)) {
    if (NAMED_SET.has(word[0].toLowerCase())) return word[0];
  }
  return undefined;
}

/**
 * Scans a text for fixed color values.
 * @returns {{rule: string, match: string, line: number}[]}
 */
export function scanText(text, depth = 0) {
  const findings = [];
  const lineOf = (index) => text.slice(0, index).split("\n").length;
  const add = (rule, match, index) => findings.push({ rule, match: match.slice(0, 120), line: lineOf(index) });
  for (const rule of RULES) {
    for (const m of text.matchAll(rule.re)) add(rule.id, m[0], m.index);
  }
  for (const m of text.matchAll(COLOR_PROPERTY)) {
    if (namedColorIn(m[2])) add("named-color", `${m[1]}: ${m[2].trim()}`, m.index);
  }
  // Named colors assigned in JS, e.g. el.style.color = "red" or {color: "white"}.
  const quoted = /\b\w*colou?r\w*["']?\s*[:=]\s*["'`]([a-z]+)["'`]/gi;
  for (const m of text.matchAll(quoted)) {
    if (NAMED_SET.has(m[1].toLowerCase())) add("named-color", m[0], m.index);
  }
  for (const m of text.matchAll(COLOR_ATTRIBUTE)) {
    if (NAMED_SET.has(m[2].toLowerCase())) add("color-attribute", m[0], m.index);
  }
  for (const re of [STYLE_ASSIGNMENT, SET_PROPERTY]) {
    for (const m of text.matchAll(re)) {
      if (namedColorIn(m[3])) add("style-assignment", m[0], m.index);
    }
  }
  for (const m of text.matchAll(QUOTED_NAMED)) add("named-string", m[0], m.index);
  if (depth === 0) {
    for (const m of text.matchAll(SVG_DATA_URI)) {
      let decoded;
      try {
        decoded = decodeURIComponent(m[0]);
      } catch {
        continue;
      }
      if (decoded === m[0]) continue;
      for (const inner of scanText(decoded, 1)) add(`data-uri/${inner.rule}`, inner.match, m.index);
    }
  }
  // One finding per rule and position is enough.
  const seen = new Set();
  return findings.filter((f) => {
    const key = `${f.rule}|${f.line}|${f.match}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

const SCANNED_EXT = new Set([".ts", ".js", ".mjs", ".css", ".html", ".svg", ".json"]);

function listFiles(path) {
  const stat = statSync(path);
  if (stat.isFile()) return [path];
  return readdirSync(path, { withFileTypes: true }).flatMap((entry) => {
    const full = join(path, entry.name);
    if (entry.isDirectory()) return listFiles(full);
    return SCANNED_EXT.has(extname(entry.name)) ? [full] : [];
  });
}

/**
 * Scans files/directories.
 * @returns {{file: string, rule: string, match: string, line: number}[]}
 */
export function scanPaths(paths) {
  return scanFiles(paths.flatMap(listFiles));
}

function scanFiles(files) {
  return files.flatMap((file) =>
    scanText(readFileSync(file, "utf8")).map((f) => ({ file: relative(ROOT, file).replaceAll("\\", "/"), ...f })),
  );
}

const DEFAULT_TARGETS = ["src", "dist/massha-card.js"];

function main(argv) {
  const requested = argv.length > 0 ? argv : DEFAULT_TARGETS;
  const targets = [];
  let missing = false;
  for (const target of requested) {
    const full = resolve(ROOT, target);
    if (existsSync(full)) targets.push(full);
    else {
      console.error(`check:colors: ${target} not found${target.startsWith("dist") ? " (run npm run build first)" : ""}`);
      missing = true;
    }
  }
  const files = targets.flatMap(listFiles);
  const findings = scanFiles(files);
  for (const f of findings) console.error(`${f.file}:${f.line}  [${f.rule}]  ${f.match}`);
  if (findings.length > 0 || missing) {
    console.error(`check:colors: ${findings.length} fixed color value(s) in ${files.length} file(s).`);
    return 1;
  }
  console.log(`check:colors: OK, ${files.length} file(s) without fixed color values.`);
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
