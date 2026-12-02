// Search: focus after "Show all", focus clear of the sticky area, chips as one tab stop, the
// library switch, headings.
import "../helpers/dom.ts";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { MaApi } from "../../src/api/ma.ts";
import { MasshaMediaRow } from "../../src/components/media-row.ts";
import { validateConfig } from "../../src/config.ts";
import { MasshaSearch } from "../../src/views/search.ts";
import { sessionRecent } from "../../src/views/search/model.ts";
import type { CardContext } from "../../src/types.ts";
import { $, settle } from "../helpers/dom.ts";
import { CONFIG_ENTRY_ID, fakeHass, type ServiceCall } from "../helpers/fixtures.ts";
import { respond } from "./fixtures/results.ts";

const ctx: CardContext = { selectPlayer() {}, openTab() {}, notify() {} };

async function mount() {
  const hass = fakeHass({ language: "de", responses: { "music_assistant.search": (call: ServiceCall) => respond(call.data) } });
  const api = new MaApi({ hass: () => hass, configEntryId: () => CONFIG_ENTRY_ID, notify() {} });
  const el = document.createElement("massha-search") as MasshaSearch;
  Object.assign(el, { hass, api, ctx, playerId: undefined, config: validateConfig({ type: "custom:massha-card" }) });
  document.body.append(el);
  await settle(el);
  return el;
}

async function search(el: MasshaSearch, text: string) {
  el.setQuery(text, true);
  await settle(el);
}

const css = (styles: unknown) =>
  ([styles] as unknown[])
    .flat(10)
    .map((s) => (s as { cssText: string }).cssText)
    .join("\n");

beforeEach(() => sessionRecent.clear());
afterEach(() => {
  document.body.innerHTML = "";
});

describe("<massha-search> keyboard and focus", () => {
  it("“Show all” hands the focus to the pressed filter chip", async () => {
    const el = await mount();
    await search(el, "test");
    const showAll = $(el, ".show-all");
    showAll.focus();
    showAll.click();
    await settle(el);
    const active = el.shadowRoot!.activeElement as HTMLElement;
    assert.ok(active?.classList.contains("chip"), "focus on a chip");
    assert.equal(active.getAttribute("aria-pressed"), "true");
    assert.equal(active.textContent!.trim(), "Titel");
  });

  it("the filter chips are one tab stop: the pressed chip", async () => {
    const el = await mount();
    const chips = [...el.shadowRoot!.querySelectorAll<HTMLButtonElement>(".filters .chip")];
    assert.deepEqual(chips.map((c) => c.tabIndex), [0, -1, -1, -1, -1, -1, -1, -1]);
    el.setFilter("albums");
    await settle(el);
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(chips.find((c) => c.tabIndex === 0)!.textContent!.trim(), "Alben");
  });

  it("recent searches: one wrapping chip row, one tab stop", async () => {
    sessionRecent.add("demo");
    sessionRecent.add("a very long recent search term that does not fit");
    const el = await mount();
    const row = $(el, "massha-chip-row.recent-chips");
    assert.ok(row.hasAttribute("wrap"));
    assert.equal(row.getAttribute("role"), "group");
    const chips = [...row.querySelectorAll<HTMLButtonElement>(".chip")];
    assert.deepEqual(chips.map((c) => c.tabIndex).sort(), [-1, 0]);
    // Long chips shrink with the row instead of overflowing it.
    assert.match(css(MasshaSearch.styles), /\.chip \.chip-pill \{[^}]*min-width: 0;[^}]*max-width: 100%;/);
  });

  it("focused rows and buttons stop below the sticky field and chips", () => {
    assert.match(css(MasshaMediaRow.styles), /\.main,\s*\.icon-btn \{\s*scroll-margin-top: var\(--massha-scroll-margin-top, 0px\);/);
    assert.match(css(MasshaSearch.styles), /\.show-all,[\s\S]*?scroll-margin-top: var\(--massha-scroll-margin-top, 0px\);/);
  });

  it("measures the sticky area and sets the scroll margin", async () => {
    const g = globalThis as unknown as { ResizeObserver?: unknown };
    const saved = g.ResizeObserver;
    const callbacks: (() => void)[] = [];
    g.ResizeObserver = class {
      constructor(fn: () => void) {
        callbacks.push(fn);
      }
      observe() {}
      disconnect() {}
    };
    try {
      const el = await mount();
      const top = $(el, ".top");
      Object.defineProperty(top, "offsetHeight", { value: 101.4, configurable: true });
      for (const fn of callbacks) fn();
      assert.equal(el.style.getPropertyValue("--massha-scroll-margin-top"), "110px");
    } finally {
      g.ResizeObserver = saved;
    }
  });
});

describe("<massha-search> semantics", () => {
  it("one hidden h2, groups instead of region landmarks", async () => {
    const el = await mount();
    await search(el, "test");
    const h2 = el.shadowRoot!.querySelectorAll("h2");
    assert.equal(h2.length, 1);
    assert.equal(h2[0]!.textContent!.trim(), "Suche");
    assert.ok(h2[0]!.classList.contains("visually-hidden"));
    assert.equal(el.shadowRoot!.querySelectorAll("section").length, 0);
    assert.ok(el.shadowRoot!.querySelectorAll(".group[role=group]").length > 1);
  });

  it("the library switch shows its state by position and size, not by tint alone", async () => {
    const el = await mount();
    const lib = $(el, ".lib");
    assert.equal(lib.getAttribute("role"), "switch");
    assert.equal(lib.getAttribute("aria-checked"), "false");
    lib.click();
    await settle(el);
    assert.equal(lib.getAttribute("aria-checked"), "true");
    const styles = css(MasshaSearch.styles);
    assert.match(styles, /\.lib\[aria-checked="true"\] \.knob \{[^}]*transform: translate\(13px, -50%\);/);
  });
});
