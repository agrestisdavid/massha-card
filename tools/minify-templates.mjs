// Minifies static CSS, HTML and SVG text in Lit templates while preserving interpolations.

import { parse } from "acorn";

const SOURCE_MODULE = /[\\/]src[\\/].*\.ts$/;

/** Splits CSS into quoted and unquoted runs, eliding comments only outside strings. */
function splitCss(text) {
  const parts = [];
  let plain = "";
  let end = 0;
  // A static template part may end inside a quote, just before an interpolation.
  const tokens = /"(?:\\[\s\S]?|[^"\\])*(?:"|$)|'(?:\\[\s\S]?|[^'\\])*(?:'|$)|\/\*[\s\S]*?\*\//g;
  for (const token of text.matchAll(tokens)) {
    plain += text.slice(end, token.index);
    end = token.index + token[0].length;
    if (token[0].startsWith("/*")) continue;
    parts.push([false, plain], [true, token[0]]);
    plain = "";
  }
  parts.push([false, plain + text.slice(end)]);
  return parts;
}

/**
 * Minifies one static part of a `css` template. `first`/`last`: the part starts/ends the
 * template (only there whitespace is trimmed; next to an interpolation one space stays).
 */
export function minifyCss(text, { first = true, last = true } = {}) {
  let out = splitCss(text)
    .map(([quoted, part]) =>
      quoted
        ? part
        : part
            .replace(/\s+/g, " ")
            .replace(/ ?([{};,>]) ?/g, "$1")
            .replace(/: /g, ":")
            .replace(/;}/g, "}")
            // 0.875rem -> .875rem (not after a digit, a dot, a letter or a minus sign)
            .replace(/(^|[^\w.-])0\.(\d)/g, "$1.$2"),
    )
    .join("");
  if (first) out = out.replace(/^ /, "");
  if (last) out = out.replace(/ $/, "");
  return out;
}

/** Minifies one static part of an `html`/`svg` template: whitespace runs become one space. */
export function minifyHtml(text) {
  return text.replace(/\s+/g, " ");
}

function walk(node, visit) {
  if (!node || typeof node.type !== "string") return;
  visit(node);
  for (const key of Object.keys(node)) {
    const value = node[key];
    if (Array.isArray(value)) for (const child of value) walk(child, visit);
    else if (value && typeof value === "object" && typeof value.type === "string") walk(value, visit);
  }
}

/** Returns the code with minified template parts, or null when nothing changed. */
export function minifyTemplates(code) {
  const ast = parse(code, { ecmaVersion: "latest", sourceType: "module" });
  const edits = [];
  walk(ast, (node) => {
    if (node.type !== "TaggedTemplateExpression" || node.tag.type !== "Identifier") return;
    const tag = node.tag.name;
    const isCss = tag === "css";
    if (!isCss && tag !== "html" && tag !== "svg") return;
    const quasis = node.quasi.quasis;
    quasis.forEach((q, index) => {
      const raw = code.slice(q.start, q.end);
      const min = isCss ? minifyCss(raw, { first: index === 0, last: index === quasis.length - 1 }) : minifyHtml(raw);
      if (min !== raw) edits.push({ start: q.start, end: q.end, text: min });
    });
  });
  if (edits.length === 0) return null;
  edits.sort((a, b) => b.start - a.start);
  let out = code;
  for (const edit of edits) out = out.slice(0, edit.start) + edit.text + out.slice(edit.end);
  return out;
}

/** Runs on application modules after TypeScript has been stripped. */
export function minifyLitTemplates() {
  return {
    name: "minify-lit-templates",
    transform(code, id) {
      if (!SOURCE_MODULE.test(id)) return null;
      const out = minifyTemplates(code);
      return out === null ? null : { code: out, map: null };
    },
  };
}
