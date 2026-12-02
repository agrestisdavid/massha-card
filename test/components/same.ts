// Identity check for DOM nodes. assert.equal() on two different happy-dom elements builds a deep
// diff of both object graphs, which can run for a minute and end in "Array buffer allocation
// failed"; this fails at once with a short description instead.
import assert from "node:assert/strict";

function describe(value: unknown): string {
  if (value && typeof value === "object" && "tagName" in value) {
    const el = value as Element;
    const cls = el.getAttribute("class");
    const label = el.getAttribute("aria-label");
    return `<${el.tagName.toLowerCase()}${cls ? ` class="${cls}"` : ""}${label ? ` aria-label="${label}"` : ""}>`;
  }
  return String(value);
}

export function assertSame(actual: unknown, expected: unknown, message?: string): void {
  if (actual === expected) return;
  assert.fail(`${message ? `${message}: ` : ""}expected ${describe(expected)}, got ${describe(actual)}`);
}
