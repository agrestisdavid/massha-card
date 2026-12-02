// Keyboard focus, semantics and accessible names in the library view.
import "../helpers/dom.ts";
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import type { MasshaMediaRow } from "../../src/components/media-row.ts";
import { MasshaLibrary } from "../../src/views/library.ts";
import { $ } from "../helpers/dom.ts";
import { type ServiceCall } from "../helpers/fixtures.ts";
import { deferred, demoItems, idle, item, libraryHass, libraryResponder, mountLibrary, rows } from "../library/helpers.ts";
import { assertSame } from "./same.ts";

const album = item("ma/library-album.json", 0);

afterEach(() => {
  document.body.innerHTML = "";
});

const css = () =>
  ([MasshaLibrary.styles] as unknown[])
    .flat(10)
    .map((s) => (s as { cssText: string }).cssText)
    .join("\n");

describe("library: focus", () => {
  it("“Load more” stays focusable while loading and hands the focus to the first new row", async () => {
    const responder = libraryResponder({ playlist: demoItems("playlist", 75) });
    const gate = deferred<void>();
    let n = 0;
    const hass = libraryHass({
      responses: {
        "music_assistant.get_library": async (call: ServiceCall) => {
          n += 1;
          if (n > 1) await gate.promise;
          return responder(call);
        },
      },
    });
    const { el } = await mountLibrary(hass);
    const more = $(el, ".more");
    more.focus();
    more.click();
    await idle(el);
    assertSame($(el, ".more"), more, "the same button while it loads");
    assert.equal(more.getAttribute("aria-disabled"), "true");
    assert.equal(more.hasAttribute("disabled"), false);
    assertSame(el.shadowRoot!.activeElement, more);
    gate.resolve();
    await idle(el);
    assert.equal(rows(el).length, 75);
    assertSame(el.shadowRoot!.querySelector(".more"), null, "the end: the button is gone");
    const row50 = el.shadowRoot!.querySelectorAll<MasshaMediaRow>(".overview massha-media-row")[50]!;
    assertSame(el.shadowRoot!.activeElement, row50, "focus on the first new row");
    assert.equal(row50.item!.name, rows(el)[50]!.name);
  });

  it("focus(): Back in a detail view, else the pressed category chip", async () => {
    const { el } = await mountLibrary();
    el.focus();
    assert.equal(el.shadowRoot!.activeElement?.getAttribute("aria-pressed"), "true");
    el.params = { open: { uri: album.uri, mediaType: album.mediaType, name: album.name, item: album } };
    await idle(el);
    el.focus();
    assertSame(el.shadowRoot!.activeElement, $(el, ".detail .back"));
  });
});

describe("library: semantics and texts", () => {
  it("no region landmarks; a hidden h2 in the overview; Back names the library; ⋮ has aria-expanded", async () => {
    const { el } = await mountLibrary(undefined, { params: { open: { uri: album.uri, mediaType: album.mediaType, name: album.name, item: album } } });
    assert.equal(el.shadowRoot!.querySelectorAll("section").length, 0);
    assert.equal($(el, ".overview h2").textContent!.trim(), "Mediathek");
    assert.equal($(el, ".detail").getAttribute("role"), "group");
    assert.equal($(el, ".detail .back").getAttribute("aria-label"), "Zurück zur Mediathek");
    assert.equal($(el, ".detail .more-btn").getAttribute("aria-expanded"), "false");
    for (const button of el.shadowRoot!.querySelectorAll("button")) {
      const title = button.getAttribute("title");
      assert.ok(!title || title !== button.getAttribute("aria-label"), `title repeats the name: ${button.className}`);
    }
  });

  it("English: category names inside sentences in lower case", async () => {
    const hass = libraryHass({ language: "en" });
    const { el } = await mountLibrary(hass);
    const input = $(el, ".filter input");
    assert.equal(input.getAttribute("placeholder"), "Filter playlists");
    assert.equal(input.getAttribute("aria-label"), "Filter playlists");
  });

  it("errors: own translated text, the raw message of Home Assistant only in the title", async () => {
    const hass = libraryHass({
      responses: {
        "music_assistant.get_library": () => {
          throw new Error("Service unavailable");
        },
      },
    });
    const { el } = await mountLibrary(hass);
    const error = $(el, ".state.error");
    assert.equal($(el, ".state.error .text").textContent!.trim(), "Der Lautsprecher ist nicht verfügbar.");
    assert.equal($(el, ".state.error .text").getAttribute("title"), "Service unavailable");
    assert.doesNotMatch(error.textContent!, /Service unavailable/);
    assert.ok(error.querySelector(".text-btn.retry"));
  });
});

describe("library: field, menu and the play pill", () => {
  it("the filter is the shared field: 44 px, 16 px text, 40 px clear button", async () => {
    const { el } = await mountLibrary();
    assert.ok($(el, ".filter").classList.contains("field"));
    const styles = css();
    assert.match(styles, /\.field \{[^}]*height: 44px;/);
    assert.match(styles, /\.field input \{[^}]*font-size: 1rem;/);
    assert.doesNotMatch(styles, /\.filter \.icon-btn \{[^}]*36px/);
  });

  it("the sort menu scrolls inside a bounded height", async () => {
    const { el } = await mountLibrary();
    $(el, ".sort-btn").click();
    await idle(el);
    assert.ok($(el, ".sort-wrap .menu").classList.contains("menu-surface"));
    assert.match(css(), /\.menu \{[^}]*max-height: [^;]+;[^}]*overflow-y: auto;/);
  });

  it("“Load more” and retry share the text button of all tabs", async () => {
    const hass = libraryHass({ responses: { "music_assistant.get_library": libraryResponder({ playlist: demoItems("playlist", 60) }) } });
    const { el } = await mountLibrary(hass);
    assert.ok($(el, ".more").classList.contains("text-btn"));
  });

  it("“Play” is tinted, its label in the text color", () => {
    assert.match(css(), /\.pill\.primary \{[^}]*color-mix\(in srgb, var\(--primary-color\) 20%[^}]*color: var\(--primary-text-color\);/);
  });
});
