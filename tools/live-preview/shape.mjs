// Structural comparison of JSON answers: which fields (paths) and value types appear in the
// live answers but not in the anonymized fixtures, and the other way round. Only field
// names and types are compared, never values.

function typeOf(value) {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  return typeof value;
}

/**
 * Adds the shape of `value` to `out` (Map path -> Set of types).
 * Arrays use `[]` for their elements; objects whose keys are ids (entity ids, …) can be
 * collapsed with `mapPaths` (Set of paths treated as maps: their keys become `{*}`).
 */
export function addShape(value, out = new Map(), path = "$", mapPaths = new Set()) {
  const type = typeOf(value);
  if (!out.has(path)) out.set(path, new Set());
  out.get(path).add(type);
  if (type === "array") {
    for (const item of value) addShape(item, out, `${path}[]`, mapPaths);
  } else if (type === "object") {
    const isMap = mapPaths.has(path);
    for (const [key, child] of Object.entries(value)) addShape(child, out, isMap ? `${path}.{*}` : `${path}.${key}`, mapPaths);
  }
  return out;
}

/** Shape of several samples merged. */
export function shapeOfAll(samples, mapPaths = new Set()) {
  const out = new Map();
  for (const sample of samples) addShape(sample, out, "$", mapPaths);
  return out;
}

/**
 * Differences between a live shape and a fixture shape:
 *   onlyLive      paths the fixtures never show (new or unexpected fields)
 *   onlyFixture   paths the live answers did not contain (maybe optional, maybe renamed)
 *   types         paths with different value types (e.g. string vs null)
 * Paths below a path that is missing on the other side are folded into it.
 */
export function compareShapes(live, fixture) {
  const onlyLive = [];
  const onlyFixture = [];
  const types = [];
  const folded = (path, missing) => missing.some((m) => path.startsWith(`${m}.`) || path.startsWith(`${m}[]`));
  for (const path of [...live.keys()].sort()) {
    if (!fixture.has(path)) {
      if (!folded(path, onlyLive)) onlyLive.push(path);
      continue;
    }
    const a = [...live.get(path)].sort();
    const b = [...fixture.get(path)].sort();
    if (a.join() !== b.join()) types.push({ path, live: a, fixture: b });
  }
  for (const path of [...fixture.keys()].sort()) {
    if (!live.has(path) && !folded(path, onlyFixture)) onlyFixture.push(path);
  }
  return { onlyLive, onlyFixture, types };
}

/** Markdown lines for one comparison. */
export function formatComparison(title, diff) {
  const lines = [`### ${title}`];
  if (!diff.onlyLive.length && !diff.onlyFixture.length && !diff.types.length) {
    lines.push("", "No differences.");
    return lines.join("\n");
  }
  if (diff.onlyLive.length) lines.push("", "Live only (missing from fixtures):", ...diff.onlyLive.map((p) => `- \`${p}\``));
  if (diff.onlyFixture.length) lines.push("", "Fixture only (not observed live):", ...diff.onlyFixture.map((p) => `- \`${p}\``));
  if (diff.types.length) {
    lines.push("", "Different types:", ...diff.types.map((t) => `- \`${t.path}\`: live ${t.live.join("|")}, Fixture ${t.fixture.join("|")}`));
  }
  return lines.join("\n");
}
