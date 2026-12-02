// Audiobook shelf rendering, paging and keyboard navigation.
import "../helpers/dom.ts";
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import type { ItemEventDetail, PlayEventDetail } from "../../src/components/events.ts";
import "../../src/views/audiobooks.ts";
import type { MasshaAudiobooks } from "../../src/views/audiobooks.ts";
import { CONTINUE_LIMIT, PAGE_LIMIT } from "../../src/views/audiobooks/model.ts";
import { $ } from "../helpers/dom.ts";
import { CONFIG_ENTRY_ID, type ServiceCall } from "../helpers/fixtures.ts";
import { flush } from "../helpers/panel-setup.ts";
import {
  deferred,
  demoLibrary,
  headings,
  idle,
  libraryCalls,
  libraryResponder,
  mountView,
  shelf,
  status,
  tileButton,
  tileNames,
  tiles,
  timeoutError,
} from "../discover/helpers.ts";

const TAG = "massha-audiobooks";
type View = MasshaAudiobooks & { updateComplete: Promise<boolean> };
const T = { timeout: 15_000 };

afterEach(() => {
  document.body.innerHTML = "";
});

function view(options: Parameters<typeof mountView>[1] = {}) {
  return mountView<View>(TAG, options);
}

describe("<massha-audiobooks>", T, () => {
  it("continue listening (last played first) and all audiobooks by name, in parallel with flat data", async () => {
    const gate = deferred<void>();
    const responder = libraryResponder();
    const m = await mountView<View>(TAG, {
      responses: {
        "music_assistant.get_library": async (call: ServiceCall) => {
          if (call.data?.order_by) await gate.promise;
          return responder(call);
        },
      },
    });
    // Both requests are out before any answer came back.
    assert.equal(libraryCalls(m).length, 2);
    gate.resolve();
    await idle(m.el);
    assert.deepEqual(libraryCalls(m), [
      { config_entry_id: CONFIG_ENTRY_ID, media_type: "audiobook", order_by: "last_played_desc", limit: CONTINUE_LIMIT },
      { config_entry_id: CONFIG_ENTRY_ID, media_type: "audiobook", order_by: "sort_name", limit: PAGE_LIMIT },
    ]);
    assert.deepEqual(headings(m.el), ["Weiterhören", "Alle Hörbücher"]);
    // The responder reverses *_desc: the last books come first.
    assert.deepEqual(tileNames(m.el, "continue").slice(0, 2), ["Demo Book 35", "Demo Book 34"]);
    assert.equal(tiles(m.el, "continue").length, CONTINUE_LIMIT);
    assert.equal(tiles(m.el, "all").length, PAGE_LIMIT);
    assert.ok(shelf(m.el, "continue").querySelector(".tiles"), "continue: one sideways row");
    assert.ok(shelf(m.el, "all").querySelector(".grid"), "all: a grid");
    assert.equal(status(m.el), "30+ Hörbücher");
  });

  it("skeletons while loading", async () => {
    const gate = deferred<void>();
    const responder = libraryResponder();
    const m = await mountView<View>(TAG, {
      responses: {
        "music_assistant.get_library": async (call: ServiceCall) => {
          if (call.data?.order_by) await gate.promise;
          return responder(call);
        },
      },
    });
    assert.ok(shelf(m.el, "continue").querySelector(".sk-tiles"));
    assert.ok(shelf(m.el, "all").querySelector(".sk-grid"));
    assert.equal(status(m.el), "Hörbücher werden geladen");
    assert.equal($(m.el, ".scroll").getAttribute("aria-busy"), "true");
    gate.resolve();
    await idle(m.el);
    assert.ok(m.el.shadowRoot!.querySelector(".sk-grid") === null);
  });

  it("load more appends the next page and moves the focus to the first new book", async () => {
    const m = await view();
    const more = shelf(m.el, "all").querySelector<HTMLButtonElement>(".more")!;
    assert.equal(more.textContent!.trim(), "Mehr laden");
    more.focus();
    more.click();
    await flush(m.el);
    assert.equal(more.getAttribute("aria-disabled"), "true");
    assert.equal(more.textContent!.trim(), "Lädt …");
    await idle(m.el);
    assert.deepEqual(libraryCalls(m).at(-1), { config_entry_id: CONFIG_ENTRY_ID, media_type: "audiobook", order_by: "sort_name", limit: PAGE_LIMIT, offset: PAGE_LIMIT });
    assert.equal(tiles(m.el, "all").length, 35);
    assert.ok(shelf(m.el, "all").querySelector(".more") === null, "all loaded");
    const focused = m.el.shadowRoot!.activeElement as unknown as { item?: { name: string } };
    assert.equal(focused?.item?.name, "Demo Book 31");
    assert.equal(tileButton(tiles(m.el, "all")[30]!).getAttribute("tabindex"), "0", "the new tile is the tab stop of the grid");
    assert.equal(status(m.el), "35 Hörbücher");
  });

  it("a failed page keeps the books and offers to try again", async () => {
    let fail = false;
    const responder = libraryResponder();
    const m = await view({
      responses: {
        "music_assistant.get_library": (call: ServiceCall) => {
          if (fail && call.data?.offset) throw timeoutError();
          return responder(call);
        },
      },
    });
    fail = true;
    shelf(m.el, "all").querySelector<HTMLButtonElement>(".more")!.click();
    await idle(m.el);
    assert.equal(tiles(m.el, "all").length, PAGE_LIMIT);
    const msg = shelf(m.el, "all").querySelector(".more-row .msg")!;
    assert.equal(msg.getAttribute("role"), "alert");
    assert.match(msg.textContent!, /Weitere Einträge konnten nicht geladen werden/);
    fail = false;
    shelf(m.el, "all").querySelector<HTMLButtonElement>(".more")!.click();
    await idle(m.el);
    assert.equal(tiles(m.el, "all").length, 35);
    assert.ok(shelf(m.el, "all").querySelector(".more-row") === null);
  });

  it("a tap plays the audiobook, ⋮ opens the play menu", async () => {
    const m = await view();
    const events: { type: string; detail: unknown }[] = [];
    for (const type of ["massha-play", "massha-open", "massha-menu"]) document.body.addEventListener(type, (ev) => events.push({ type, detail: (ev as CustomEvent).detail }));
    const tile = tiles(m.el, "all")[0]!;
    tileButton(tile).click();
    tileButton(tile, "more").click();
    assert.deepEqual(events.map((e) => e.type), ["massha-play", "massha-menu"]);
    assert.equal((events[0]!.detail as PlayEventDetail).item.mediaType, "audiobook");
    assert.deepEqual((events[0]!.detail as PlayEventDetail).options, { enqueue: "play" });
    assert.equal((events[1]!.detail as ItemEventDetail).item.name, "Demo Book 01");
  });

  it("an error stays in its shelf", async () => {
    const responder = libraryResponder();
    const m = await view({
      responses: {
        "music_assistant.get_library": (call: ServiceCall) => {
          if (call.data?.order_by === "last_played_desc") throw timeoutError();
          return responder(call);
        },
      },
    });
    assert.ok(shelf(m.el, "continue").querySelector(".shelf-error"));
    assert.equal(tiles(m.el, "all").length, PAGE_LIMIT);
    assert.equal(status(m.el), "Einige Hörbücher konnten nicht geladen werden");
  });

  it("every shelf failing: one error; no audiobooks: a calm hint", async () => {
    const failing = await view({
      responses: {
        "music_assistant.get_library": (call: ServiceCall) => {
          if (call.data?.order_by) throw timeoutError();
          return { items: [], limit: 1, offset: 0, order_by: "name", media_type: "audiobook" };
        },
      },
    });
    assert.equal($(failing.el, ".placeholder.error .title").textContent!.trim(), "Hörbücher konnten nicht geladen werden");
    document.body.innerHTML = "";
    const empty = await view({ responses: { "music_assistant.get_library": libraryResponder({ ...demoLibrary(), audiobook: [] }) } });
    assert.deepEqual(headings(empty.el), []);
    assert.equal($(empty.el, ".placeholder.empty .title").textContent!.trim(), "Noch keine Hörbücher in der Mediathek");
  });

  it("English texts", async () => {
    const m = await view({ language: "en" });
    assert.deepEqual(headings(m.el), ["Continue listening", "All audiobooks"]);
    assert.equal($(m.el, ".refresh").getAttribute("aria-label"), "Refresh audiobooks");
  });
});
