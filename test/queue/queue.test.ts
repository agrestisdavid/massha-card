// <massha-queue>: states, the three modes (basic / full / jump), paging, windowing and the
// fallback when the Music Assistant server refuses the list.

import "../helpers/dom.ts";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { catalogs } from "../../src/i18n/catalogs.ts";
import ja from "../../src/i18n/locales/ja.ts";
import { packCatalog } from "../../src/i18n/schema.ts";
import { HINT_STORAGE_KEY } from "../../src/panel/queue.ts";
import { assertSame } from "../components/same.ts";
import type { ServiceCall } from "../helpers/fixtures.ts";
import { LIVING, flush, haError, longQueue, mountQueue, queueResponder, row, rowIndices, sleep, text, type MountedQueue } from "./setup.ts";

const mounted: MountedQueue[] = [];
async function mount(...args: Parameters<typeof mountQueue>): Promise<MountedQueue> {
  const m = await mountQueue(...args);
  mounted.push(m);
  await flush(m.el);
  return m;
}

beforeEach(() => localStorage.clear());
afterEach(() => {
  for (const m of mounted.splice(0)) m.el.remove();
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((ok) => {
    resolve = ok;
  });
  return { promise, resolve };
}

/** Gives the scroller a layout (happy-dom has none) and scrolls it. */
function layout(m: MountedQueue, height = 560): HTMLElement {
  const scroller = m.root().querySelector<HTMLElement>(".scroll")!;
  Object.defineProperty(scroller, "clientHeight", { configurable: true, get: () => height });
  Object.defineProperty(scroller, "scrollHeight", {
    configurable: true,
    get: () => Number.parseFloat(m.root().querySelector<HTMLElement>(".list")?.style.height ?? "0") + 120,
  });
  return scroller;
}

async function scrollTo(m: MountedQueue, top: number): Promise<void> {
  const scroller = m.root().querySelector<HTMLElement>(".scroll")!;
  scroller.scrollTop = top;
  scroller.dispatchEvent(new Event("scroll"));
  await sleep(40);
  await flush(m.el);
}

describe("states", () => {
  it("no player", async () => {
    const m = await mount({ playerId: undefined });
    assert.equal(text(m.root(), ".placeholder .title"), "Kein Lautsprecher ausgewählt");
    assert.equal(m.calls().length, 0);
    assert.equal(text(m.root(), "h2"), "Warteschlange");
  });

  it("unavailable and off: no request", async () => {
    const m = await mount({ playerId: "media_player.bedroom" });
    assert.equal(text(m.root(), ".placeholder .title"), "Bedroom ist nicht verfügbar");
    const off = await mount();
    const before = off.queueCalls().length;
    await off.patch(LIVING, "off");
    await flush(off.el);
    assert.equal(text(off.root(), ".placeholder .title"), "Living Room ist aus");
    assert.equal(off.queueCalls().length, before);
    assert.equal(m.calls().length, 0);
  });

  it("AirPlay (no MA queue): now playing from the player, a calm note, no request", async () => {
    const m = await mount({ playerId: "media_player.patio" });
    assert.equal(text(m.root(), ".now .name"), "Sunday Talk");
    assert.equal(text(m.root(), ".placeholder .title"), "Keine Music-Assistant-Warteschlange");
    assert.equal(text(m.root(), ".placeholder .text"), "Patio spielt gerade über AirPlay.");
    assert.equal(m.queueCalls().length, 0);
  });

  it("'No active queue' from HA looks the same", async () => {
    const m = await mount({ playerId: "media_player.office" });
    assert.equal(m.queueCalls().length, 1);
    assert.equal(text(m.root(), ".placeholder .title"), "Keine Music-Assistant-Warteschlange");
    assertSame(m.root().querySelector(".placeholder.error"), null);
  });

  it("empty queue: 'Open search', the clear button stays but is off", async () => {
    const m = await mount({ playerId: "media_player.kitchen" });
    assert.equal(text(m.root(), ".placeholder .title"), "Die Warteschlange ist leer");
    m.root().querySelector<HTMLButtonElement>(".to-search")!.click();
    assert.deepEqual(m.ctx.opened, [{ tab: "search", params: undefined }]);
    const clear = m.root().querySelector<HTMLButtonElement>(".clear")!;
    assert.equal(clear.getAttribute("aria-disabled"), "true");
    clear.click();
    await flush(m.el);
    assert.equal(m.calls("media_player.clear_playlist").length, 0);
  });

  it("error: an alert with the reason and 'Try again'", async () => {
    let fail = true;
    const m = await mount({
      responses: {
        "music_assistant.get_queue": () => {
          if (fail) throw haError("home_assistant_error", "Strange");
          return { [LIVING]: longQueue(10) };
        },
      },
    });
    const placeholder = m.root().querySelector(".placeholder.error")!;
    assert.equal(placeholder.getAttribute("role"), "alert");
    assert.equal(text(placeholder, ".title"), "Die Warteschlange konnte nicht geladen werden");
    assert.equal(text(placeholder, ".text"), "Strange");
    fail = false;
    // The failed page was tried once more in the basic form (it might have been a refusal).
    assert.deepEqual(m.queueCalls(), [{ limit: 50, offset: 0 }, {}]);
    m.root().querySelector<HTMLButtonElement>(".retry")!.click();
    await flush(m.el);
    assert.deepEqual(m.queueCalls().at(-1), { limit: 50, offset: 0 });
    assert.equal(m.queueCalls().length, 3);
    assertSame(m.root().querySelector(".placeholder"), null);
    assert.equal(m.el.mode, "full");
  });

  it("loading: skeleton rows with a status name", async () => {
    const answer = deferred<unknown>();
    const m = await mountQueue({ responses: { "music_assistant.get_queue": () => answer.promise } });
    mounted.push(m);
    const skeleton = m.root().querySelector(".skeleton")!;
    assert.equal(skeleton.getAttribute("role"), "status");
    assert.equal(skeleton.getAttribute("aria-label"), "Warteschlange wird geladen");
    assert.equal(text(m.root(), ".now .name"), "Night Drive", "now playing comes from the player at once");
    answer.resolve({ [LIVING]: longQueue(10) });
    await flush(m.el);
    assertSame(m.root().querySelector(".skeleton"), null);
  });
});

describe("basic mode (HA 2026.11)", () => {
  it("up next, the count and one calm note; get_queue without fields", async () => {
    const m = await mount({ version: "2026.11" });
    assert.deepEqual(m.queueCalls(), [{}]);
    assert.equal(m.el.mode, "basic");
    assert.equal(text(m.root(), ".now .label"), "Läuft");
    assert.equal(text(m.root(), ".now .name"), "Night Drive");
    assert.equal(text(m.root(), ".now .sub"), "Demo Artist");
    assert.equal(text(m.root(), ".scroll .label"), "Als Nächstes");
    assert.equal(text(m.root(), ".next-row .name"), "City Lights");
    assert.equal(text(m.root(), ".queue-count"), "12 Titel in der Warteschlange");
    assert.equal(text(m.root(), ".note span"), "Die ganze Liste gibt es mit einer neueren Home-Assistant-Version.");
    assertSame(m.root().querySelector(".list"), null);
    assert.equal(m.root().querySelectorAll(".note").length, 1, "once");
  });

  it("can omit the separate current-track summary without removing the next item or current list row", async () => {
    for (const m of [await mount({ version: "2026.11" }), await mount({})]) {
      m.el.showNowPlaying = false;
      await m.el.updateComplete;
      assertSame(m.root().querySelector(".now"), null);
      assert.ok(m.root().querySelector(m.el.mode === "basic" ? ".next-row" : ".row.current"));
      m.el.showNowPlaying = true;
      await m.el.updateComplete;
      assert.ok(m.root().querySelector(".now-row"));
    }
  });

  it("lets basic and full queue metadata follow the text rather than the card direction", async () => {
    const basic = await mount({ version: "2026.11", language: "ar" });
    const full = await mount({ language: "ar" });
    for (const [root, rowSelector] of [[basic.root(), ".next-row"], [full.root(), ".row.current"]] as const) {
      for (const group of [".now", rowSelector]) {
        for (const line of [".name", ".sub"]) {
          assert.equal(root.querySelector(`${group} ${line}`)?.getAttribute("dir"), "auto", `${group} ${line}`);
        }
      }
      assert.equal(root.querySelector(".scroll")?.hasAttribute("dir"), false);
    }
  });

  it("the note can be hidden for good; the focus stays in the column", async () => {
    const m = await mount({ version: "2026.11" });
    const dismiss = m.root().querySelector<HTMLButtonElement>(".note .dismiss")!;
    assert.equal(dismiss.getAttribute("aria-label"), "Hinweis ausblenden");
    dismiss.focus();
    dismiss.click();
    await flush(m.el);
    assertSame(m.root().querySelector(".note"), null);
    assert.equal(localStorage.getItem(HINT_STORAGE_KEY), "1");
    assertSame(m.root().activeElement, m.root().querySelector("h2"), "focus on the column title");
    const again = await mount({ version: "2026.11" });
    assertSame(again.root().querySelector(".note"), null, "not shown again");
  });

  it("no next item", async () => {
    const m = await mount({ version: "2026.11", playerId: "media_player.studio" });
    assert.equal(text(m.root(), ".next-row"), "Keine weiteren Titel");
    assert.equal(text(m.root(), ".now .sub"), "Bereit · The Placeholders", "ready player keeps its last medium");
  });
});

describe("full mode (HA 2026.12)", () => {
  it("the list from the current item, marked; earlier items folded", async () => {
    const m = await mount();
    assert.deepEqual(m.queueCalls(), [{ limit: 50, offset: 0 }], "one request");
    assert.equal(m.el.mode, "full");
    const list = m.root().querySelector(".list")!;
    assert.equal(list.getAttribute("role"), "list");
    assert.equal(list.getAttribute("aria-label"), "Warteschlange, 64 Titel");
    assert.equal(text(m.root(), ".head .count"), "64 Titel");
    assert.equal(rowIndices(m.root())[0], 3);
    const current = row(m.root(), 3);
    assert.ok(current.classList.contains("current"));
    assert.equal(current.getAttribute("aria-current"), "true");
    assert.equal(current.getAttribute("role"), "listitem");
    assert.equal(current.getAttribute("aria-posinset"), "4");
    assert.equal(current.getAttribute("aria-setsize"), "64");
    assert.equal(text(current, ".visually-hidden"), "Titel 4, läuft gerade:");
    assert.equal(text(current, ".name"), "Night Drive");
    assert.equal(text(current, ".dur"), "3:34");
    assert.equal(text(row(m.root(), 4), ".visually-hidden"), "Titel 5:");
    assert.equal(text(row(m.root(), 4), ".pos"), "5");
    const toggle = m.root().querySelector<HTMLButtonElement>(".earlier-toggle")!;
    assert.equal(text(toggle, "span"), "Bisher gespielt (3)");
    assert.equal(toggle.getAttribute("aria-expanded"), "false");
  });

  it("without play_queue_item the rows only show: no buttons, a tap does nothing", async () => {
    const m = await mount();
    assert.equal(m.root().querySelectorAll(".list button").length, 0);
    assert.equal(m.root().querySelector(".list .row-body")!.tagName, "DIV");
    row(m.root(), 6).querySelector<HTMLElement>(".row-body")!.click();
    await flush(m.el);
    assert.equal(m.calls("music_assistant.play_queue_item").length, 0);
    const scroller = m.root().querySelector(".scroll")!;
    assert.equal(scroller.getAttribute("tabindex"), "0", "the list scrolls by keyboard");
    assert.equal(scroller.getAttribute("role"), "region");
  });

  it("unfolding shows the loaded earlier items; no new request", async () => {
    const m = await mount();
    m.root().querySelector<HTMLButtonElement>(".earlier-toggle")!.click();
    await flush(m.el);
    assert.deepEqual(rowIndices(m.root()).slice(0, 4), [0, 1, 2, 3]);
    assert.ok(row(m.root(), 0).classList.contains("played"));
    assert.equal(m.root().querySelector(".earlier-toggle")!.getAttribute("aria-expanded"), "true");
    assertSame(m.root().querySelector(".load-earlier"), null, "everything earlier is loaded");
    assert.equal(m.queueCalls().length, 1);
  });

  it("'Load more' asks for the next page by offset; at the end the button goes", async () => {
    const m = await mount();
    const more = m.root().querySelector<HTMLButtonElement>(".more")!;
    assert.equal(text(more, "span"), "Mehr laden");
    more.click();
    await flush(m.el);
    assert.deepEqual(m.queueCalls(), [{ limit: 50, offset: 0 }, { limit: 50, offset: 50 }]);
    assertSame(m.root().querySelector(".more"), null);
    assert.equal(m.root().querySelector<HTMLElement>(".list")!.style.height, `${61 * 56}px`);
  });

  it("items without media and radio stations", async () => {
    const m = await mount();
    const scroller = layout(m);
    m.root().querySelector<HTMLButtonElement>(".more")!.click();
    await flush(m.el);
    await scrollTo(m, 36 * 56);
    assert.ok(scroller.scrollTop > 0);
    assert.equal(text(row(m.root(), 40), ".name"), "Demo FM");
    assertSame(row(m.root(), 40).querySelector(".dur"), null);
    assert.equal(text(row(m.root(), 41), ".name"), "Unknown Artist - Lost Signal");
  });

  it("current item beyond the first page: one more request at its index; unfolding loads earlier pages", async () => {
    const m = await mount({ queues: { [LIVING]: longQueue(500, 120) } });
    assert.deepEqual(m.queueCalls(), [{ limit: 50, offset: 0 }, { limit: 50, offset: 120 }]);
    assert.equal(rowIndices(m.root())[0], 120);
    assert.equal(text(m.root(), ".earlier-toggle span"), "Bisher gespielt (120)");
    m.root().querySelector<HTMLButtonElement>(".earlier-toggle")!.click();
    await flush(m.el);
    assert.deepEqual(m.queueCalls().at(-1), { limit: 50, offset: 70 });
    assert.equal(rowIndices(m.root())[0], 70);
    const earlier = m.root().querySelector<HTMLButtonElement>(".load-earlier")!;
    assert.equal(text(earlier, "span"), "Frühere Titel laden");
    earlier.click();
    await flush(m.el);
    assert.deepEqual(m.queueCalls().at(-1), { limit: 50, offset: 20 });
    assert.equal(rowIndices(m.root())[0], 20);
  });

  it("uses a direction-neutral Japanese busy label for earlier and later pages", async (test) => {
    catalogs.ja = packCatalog(ja);
    test.after(() => { delete catalogs.ja; });
    const queues = { [LIVING]: longQueue(500, 120) };
    const respond = queueResponder(() => queues, true);
    const pending = new Map<number, ReturnType<typeof deferred<unknown>>>([[20, deferred()], [170, deferred()]]);
    const m = await mount({ language: "ja", queues, responses: {
      "music_assistant.get_queue": (call: ServiceCall) => pending.get(Number(call.data?.offset))?.promise ?? respond(call),
    } });
    m.root().querySelector<HTMLButtonElement>(".earlier-toggle")!.click();
    await flush(m.el);
    for (const [selector, offset] of [[".load-earlier", 20], [".more", 170]] as const) {
      const button = m.root().querySelector<HTMLButtonElement>(selector)!;
      button.click();
      try {
        await flush(m.el);
        assert.equal(button.getAttribute("aria-disabled"), "true");
        assert.equal(text(button, "span"), "追加の曲を読み込み中");
      } finally {
        pending.get(offset)!.resolve(respond(m.calls("music_assistant.get_queue").at(-1)!));
        await flush(m.el);
      }
    }
  });
});

describe("windowing", () => {
  it("500 tracks: only the rows in view are drawn, at any scroll position", async () => {
    const m = await mount({ queues: { [LIVING]: longQueue(500, 0) } });
    const scroller = layout(m);
    for (let page = 0; page < 9; page++) {
      m.root().querySelector<HTMLButtonElement>(".more")!.click();
      await flush(m.el);
    }
    assertSame(m.root().querySelector(".more"), null, "all 500 loaded");
    assert.equal(m.root().querySelector<HTMLElement>(".list")!.style.height, `${500 * 56}px`);
    await scrollTo(m, 0);
    let shown = rowIndices(m.root());
    assert.ok(shown.length <= 30, `${shown.length} rows at the top`);
    assert.equal(shown[0], 0);
    await scrollTo(m, 300 * 56);
    shown = rowIndices(m.root());
    assert.ok(shown.length <= 30, `${shown.length} rows in the middle`);
    assert.ok(shown.includes(300) && shown.includes(309), shown.join(","));
    assert.equal(row(m.root(), 300).style.top, `${300 * 56}px`);
    await scrollTo(m, 495 * 56);
    assert.ok(rowIndices(m.root()).includes(499));
    assert.ok(scroller.scrollTop > 0);
  });

  it("scrolling to the end loads the next page by itself", async () => {
    const m = await mount({ queues: { [LIVING]: longQueue(200, 0) } });
    const scroller = layout(m, 560);
    await scrollTo(m, 50 * 56 - 560 - 200);
    assert.equal(m.queueCalls().length, 1, "not yet near the end");
    await scrollTo(m, scroller.scrollHeight - 560);
    assert.deepEqual(m.queueCalls().at(-1), { limit: 50, offset: 50 });
    assert.equal(m.root().querySelector<HTMLElement>(".list")!.style.height, `${100 * 56}px`);
  });
});

describe("jump mode (HA 2027.1)", () => {
  it("rows are buttons named with their position; one focus stop on the current row", async () => {
    const m = await mount({ version: "2027.1" });
    assert.equal(m.el.mode, "jump");
    const buttons = [...m.root().querySelectorAll<HTMLButtonElement>(".list button.row-body")];
    assert.ok(buttons.length > 10);
    assert.deepEqual(buttons.filter((b) => b.tabIndex === 0).length, 1);
    const current = row(m.root(), 3).querySelector<HTMLButtonElement>("button")!;
    assert.equal(current.tabIndex, 0);
    assert.equal(current.getAttribute("aria-disabled"), "true");
    assert.equal(current.getAttribute("aria-label"), "Titel 4, läuft gerade: Night Drive · Demo Artist · Night Drive");
    const next = row(m.root(), 4).querySelector<HTMLButtonElement>("button")!;
    assert.equal(next.getAttribute("aria-label"), "Zu Titel 5 springen: City Lights · Demo Artist, Nova Sample · Night Drive");
    assert.equal(next.getAttribute("aria-disabled"), "false");
    assertSame(m.root().querySelector(".scroll")!.getAttribute("tabindex"), null, "rows take the focus");
  });

  it("a tap jumps (play_queue_item through the guard); the current row does nothing", async () => {
    const m = await mount({ version: "2027.1" });
    row(m.root(), 3).querySelector<HTMLButtonElement>("button")!.click();
    await flush(m.el);
    assert.equal(m.calls("music_assistant.play_queue_item").length, 0);
    row(m.root(), 6).querySelector<HTMLButtonElement>("button")!.click();
    await flush(m.el);
    const [call] = m.calls("music_assistant.play_queue_item");
    assert.deepEqual([call!.data, call!.target], [{ queue_item_id: "qi-0006" }, { entity_id: LIVING }]);
    // Unavailable now: the guard stops it and the API shows a hint.
    await m.patch(LIVING, "unavailable");
    assert.equal(text(m.root(), ".placeholder .title"), "Living Room ist nicht verfügbar");
  });

  it("arrow keys, Home and End move the focus stop", async () => {
    const m = await mount({ version: "2027.1" });
    const key = async (k: string) => {
      const active = m.root().activeElement as HTMLElement;
      active.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, composed: true, cancelable: true }));
      await flush(m.el);
    };
    row(m.root(), 3).querySelector<HTMLButtonElement>("button")!.focus();
    await key("ArrowDown");
    assertSame(m.root().activeElement, row(m.root(), 4).querySelector("button"), "ArrowDown");
    assert.equal(row(m.root(), 4).querySelector<HTMLButtonElement>("button")!.tabIndex, 0);
    assert.equal(row(m.root(), 3).querySelector<HTMLButtonElement>("button")!.tabIndex, -1);
    await key("End");
    assertSame(m.root().activeElement, row(m.root(), 49).querySelector("button"), "End: last loaded row (drawn although outside the window)");
    await key("ArrowDown");
    assert.deepEqual(m.queueCalls().at(-1), { limit: 50, offset: 50 }, "past the end: the next page");
    await key("Home");
    assertSame(m.root().activeElement, row(m.root(), 3).querySelector("button"), "Home");
    await key("ArrowUp");
    assertSame(m.root().activeElement, row(m.root(), 3).querySelector("button"), "stays on the first shown row");
  });

  it("after a jump the focused row stays focused and becomes the current one", async () => {
    const m = await mount({ version: "2027.1" });
    const target = row(m.root(), 6).querySelector<HTMLButtonElement>("button")!;
    target.focus();
    target.click();
    await flush(m.el);
    // MA: the medium changes and the queue moves on.
    m.queues[LIVING]!.current_index = 6;
    const item = m.queues[LIVING]!.queue_items![6]!.media_item!;
    await m.patch(LIVING, "playing", { media_content_id: item.uri, media_title: item.name });
    await sleep(450);
    await flush(m.el);
    assertSame(m.root().activeElement, target, "the same button keeps the focus");
    assert.ok(row(m.root(), 6).classList.contains("current"));
    assert.equal(target.getAttribute("aria-disabled"), "true");
    assert.equal(rowIndices(m.root())[0], 6, "earlier rows folded");
  });
});

describe("fallback when the server refuses the list", () => {
  it("basic view with its own note, remembered for the session", async () => {
    const m = await mount({
      responses: {
        "music_assistant.get_queue": (call: ServiceCall) => {
          if (call.data?.limit) throw haError("service_validation_error", "This action requires a newer Music Assistant server version.", "server_too_old");
          const { queue_items: _items, ...details } = longQueue(64);
          return { [LIVING]: details };
        },
      },
    });
    assert.deepEqual(m.queueCalls(), [{ limit: 50, offset: 0 }, {}]);
    assert.equal(m.el.mode, "basic");
    assert.equal(text(m.root(), ".note span"), "Die ganze Liste braucht einen neueren Music-Assistant-Server.");
    assert.equal(m.apiNotices.length, 0, "quietly");
    await m.patch(LIVING, "playing", { media_content_id: "apple_music://track/300002", media_title: "City Lights" });
    await flush(m.el);
    assert.deepEqual(m.queueCalls(), [{ limit: 50, offset: 0 }, {}, {}], "only the basic call from now on");
  });
});

describe("language", () => {
  it("English texts", async () => {
    const m = await mount({ language: "en" });
    assert.equal(text(m.root(), "h2"), "Queue");
    assert.equal(text(m.root(), ".now .label"), "Now playing");
    assert.equal(text(m.root(), ".earlier-toggle span"), "Played before (3)");
    assert.equal(text(m.root(), ".more span"), "Load more");
    assert.equal(m.root().querySelector(".list")!.getAttribute("aria-label"), "Queue, 64 tracks");
    assert.equal(text(row(m.root(), 4), ".visually-hidden"), "Track 5:");
  });
});
