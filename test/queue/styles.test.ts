// Color and focus rules of the queue column: the same checks the
// shared theme test runs for the card's elements, applied to <massha-queue>.

import "../helpers/dom.ts";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { cssOf, rules } from "../components/css.ts";
import { MasshaQueue } from "../../src/panel/queue.ts";
import { ROW_HEIGHT_PX } from "../../src/panel/queue/model.ts";

const CSS = cssOf(MasshaQueue.styles);

describe("queue column styles", () => {
  it("text never takes --primary-color: only icons", () => {
    const offenders = rules(CSS)
      .filter(({ body }) => /(^|[;\s])color:\s*var\(--primary-color\)/.test(body))
      .flatMap(({ selector }) => selector.split(",").map((s) => s.trim()))
      .filter((sel) => !/ha-icon$/.test(sel) && !/^\.icon-btn/.test(sel));
    assert.deepEqual(offenders, []);
  });

  it("no filled accent with --text-primary-color besides the shared round play button", () => {
    const offenders = rules(CSS)
      .filter(({ body }) => /var\(--text-primary-color\)/.test(body))
      .filter(({ selector }) => !/^\.icon-btn\.accent$/.test(selector));
    assert.deepEqual(offenders, []);
  });

  it("every focus ring adds the text-color ring; no accent-only inset bar", () => {
    let checked = 0;
    for (const { selector, body } of rules(CSS)) {
      if (!/:focus-(visible|within)/.test(selector) || !/outline: 2px solid var\(--primary-color\)/.test(body)) continue;
      checked += 1;
      assert.match(body, /box-shadow:[^;]*var\(--primary-text-color\)/, selector);
    }
    assert.ok(checked >= 5, `rings: ${checked}`);
    assert.doesNotMatch(CSS, /box-shadow: inset 3px 0 0 var\(--primary-color\)/);
  });

  it("surfaces through --massha-surface only; rows keep the 40 px targets", () => {
    const dir = new URL("../../src/panel/", import.meta.url);
    const files = (function list(path: string): string[] {
      return readdirSync(path).flatMap((name) => {
        const full = join(path, name);
        return statSync(full).isDirectory() ? list(full) : [full];
      });
    })(fileURLToPath(dir));
    for (const file of files.filter((f) => /queue/.test(f))) assert.ok(!readFileSync(file, "utf8").includes("--secondary-background-color"), file);
    assert.ok(ROW_HEIGHT_PX >= 40);
    assert.match(CSS, new RegExp(`\\.row \\{[^}]*height: ${ROW_HEIGHT_PX}px`));
  });

  it("motion: nothing animates besides the shared skeleton pulse (reduced motion respected there)", () => {
    const animations = rules(CSS).filter(({ body }) => /animation:|transition:/.test(body));
    assert.ok(animations.every(({ selector }) => selector === ".sk-row"), animations.map((r) => r.selector).join(", "));
    assert.match(CSS, /@media \(prefers-reduced-motion: no-preference\)/);
  });
});
