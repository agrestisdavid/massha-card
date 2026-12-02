// Discovery shelf ordering, loading, refresh and controls.
import "../helpers/dom.ts";
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import type { RawMediaItem } from "../../src/api/types.ts";
import { MaApi } from "../../src/api/ma.ts";
import { validateConfig } from "../../src/config.ts";
import "../../src/views/discover.ts";
import type { MasshaDiscover } from "../../src/views/discover.ts";
import { DISCOVER_ROWS, MIXED_LIMIT, ROW_LIMIT } from "../../src/views/discover/model.ts";
import { collectionHassRelevant } from "../../src/views/collection-updates.ts";
import { assertSame } from "../components/same.ts";
import { $ } from "../helpers/dom.ts";
import { CONFIG_ENTRY_ID, fakeHass, withState, type ServiceCall } from "../helpers/fixtures.ts";
import { flush, mount, recordingCtx } from "../helpers/panel-setup.ts";
import {
  deferred,
  demoLibrary,
  emptySearch,
  headings,
  idle,
  libraryCalls,
  libraryResponder,
  mountView,
  pressInTile,
  searchResponder,
  shelf,
  status,
  tileButton,
  tileNames,
  tiles,
  timeoutError,
} from "./helpers.ts";

const TAG = "massha-discover";
type View = MasshaDiscover & { updateComplete: Promise<boolean> };
const T = { timeout: 15_000 };

afterEach(() => {
  document.body.innerHTML = "";
});

const ALL_HEADINGS = [
  "Zuletzt gespielt",
  "Meistgespielte Titel",
  "Neu in der Mediathek",
  "Zufällige Alben",
  "Favoriten-Playlists",
  "Zufällige Künstler",
  "Lange nicht gehört",
  "Selten gespielt",
];

/** No radio anywhere (library empty, providers silent). */
function noRadio(): Record<string, RawMediaItem[]> {
  return { ...demoLibrary(), radio: [] };
}

function view(options: Parameters<typeof mountView>[1] = {}) {
  return mountView<View>(TAG, options);
}

describe("<massha-discover> loading", T, () => {
  it("asks every row at once with flat get_library data", async () => {
    const gate = deferred<void>();
    const responder = libraryResponder(noRadio());
    const m = await mount<View>(TAG, {
      responses: {
        "music_assistant.get_library": async (call: ServiceCall) => {
          await gate.promise;
          return responder(call);
        },
        "music_assistant.search": () => emptySearch(),
      },
    });
    await flush(m.el);
    const expected = DISCOVER_ROWS.filter((r) => !("needs" in r)).flatMap((r) =>
      r.requests.map((q) => {
        const data: Record<string, unknown> = { config_entry_id: CONFIG_ENTRY_ID, media_type: q.mediaType, limit: q.limit, order_by: q.orderBy };
        if ("favorite" in q && q.favorite) data.favorite = true;
        return data;
      }),
    );
    // All requests are out before any answer came back.
    assert.deepEqual(libraryCalls(m), expected);
    assert.deepEqual(
      libraryCalls(m).slice(0, 3).map((d) => [d.media_type, d.order_by, d.limit]),
      [
        ["playlist", "last_played_desc", MIXED_LIMIT],
        ["album", "last_played_desc", MIXED_LIMIT],
        ["artist", "last_played_desc", MIXED_LIMIT],
      ],
    );
    assert.ok(libraryCalls(m).every((d) => d.limit === ROW_LIMIT || d.limit === MIXED_LIMIT));
    // Skeletons while they load; the radio row waits for the availability.
    assert.deepEqual(headings(m.el), ALL_HEADINGS);
    assert.ok(shelf(m.el, "recent").querySelector(".sk-tiles"));
    assert.ok(shelf(m.el, "most_played").querySelector(".sk-tracks"));
    assert.equal(status(m.el), "Vorschläge werden geladen");
    gate.resolve();
    await idle(m.el);
    assert.ok(m.el.shadowRoot!.querySelector(".sk-tiles") === null);
    assert.equal(status(m.el), "8 Zeilen");
  });

  it("mixes recently played playlists, albums and artists in turn", async () => {
    const m = await view({ responses: { "music_assistant.get_library": libraryResponder(noRadio()) } });
    // *_desc reverses the invented lists (responder): newest of each type first, in turn.
    assert.deepEqual(tileNames(m.el, "recent").slice(0, 6), ["Rainy Day", "Low Tide", "Mock Orchestra", "Road Trip", "Static Bloom", "Nova Sample"]);
    assert.equal(tiles(m.el, "recent").length, 5 + 6 + 5, "all of them (fewer than the cap)");
    const roundArtist = tiles(m.el, "recent")[2]!.shadowRoot!.querySelector("massha-cover")!;
    assert.equal(roundArtist.hasAttribute("round"), true, "artists stay round");
  });

  it("tracks as rows, the rest as tiles; empty rows drop", async () => {
    const library = { ...noRadio(), playlist: noRadio().playlist!.map((p) => ({ ...p, favorite: false })) };
    const m = await view({ responses: { "music_assistant.get_library": libraryResponder(library) } });
    assert.deepEqual(
      headings(m.el),
      ALL_HEADINGS.filter((h) => h !== "Favoriten-Playlists"),
      "no favorite playlists: the row is gone",
    );
    const rows = shelf(m.el, "most_played").querySelectorAll("massha-media-row");
    assert.equal(rows.length, ROW_LIMIT);
    assert.equal(rows[0]!.getAttribute("tap-action"), "auto");
    assert.equal(shelf(m.el, "most_played").querySelector(".tracks")!.getAttribute("role"), "list");
    assert.equal(shelf(m.el, "added").getAttribute("role"), "group");
    const labelledBy = shelf(m.el, "added").getAttribute("aria-labelledby")!;
    assert.equal(m.el.shadowRoot!.getElementById(labelledBy)!.textContent!.trim(), "Neu in der Mediathek");
    assert.equal(tiles(m.el, "added")[0]!.getAttribute("role"), "listitem");
  });

  it("an error stays in its row; retry loads only that row", async () => {
    let failTracks = true;
    const responder = libraryResponder(noRadio());
    const m = await view({
      responses: {
        "music_assistant.get_library": (call: ServiceCall) => {
          if (call.data?.media_type === "track" && failTracks) throw timeoutError();
          return responder(call);
        },
      },
    });
    assert.deepEqual(headings(m.el), ALL_HEADINGS, "failed rows keep their heading");
    const most = shelf(m.el, "most_played");
    assert.ok(most.querySelector(".shelf-error"));
    assert.match(most.querySelector(".shelf-error .msg")!.textContent!, /nicht rechtzeitig/);
    assert.ok(shelf(m.el, "forgotten").querySelector(".shelf-error"));
    assert.equal(tiles(m.el, "added").length, 6, "other rows unaffected");
    assert.equal(status(m.el), "Einige Zeilen konnten nicht geladen werden");
    const before = libraryCalls(m).length;
    failTracks = false;
    const retry = most.querySelector<HTMLButtonElement>(".retry")!;
    assert.equal(retry.getAttribute("aria-label"), "Erneut versuchen: Meistgespielte Titel");
    retry.focus();
    retry.click();
    await idle(m.el);
    assert.deepEqual(libraryCalls(m).slice(before).map((d) => [d.media_type, d.order_by]), [["track", "play_count_desc"]]);
    assert.equal(shelf(m.el, "most_played").querySelectorAll("massha-media-row").length, ROW_LIMIT);
    assertSame(m.el.shadowRoot!.activeElement, shelf(m.el, "most_played").querySelector("massha-media-row"), "focus moves into the loaded row");
    assert.ok(shelf(m.el, "forgotten").querySelector(".shelf-error"), "the other failed row stays as it was");
  });

  it("a mixed row survives when one of its parts fails", async () => {
    const responder = libraryResponder(noRadio());
    const m = await view({
      responses: {
        "music_assistant.get_library": (call: ServiceCall) => {
          if (call.data?.media_type === "album" && call.data?.order_by === "last_played_desc") throw timeoutError();
          return responder(call);
        },
      },
    });
    assert.deepEqual(tileNames(m.el, "recent").slice(0, 2), ["Rainy Day", "Mock Orchestra"]);
    assert.ok(shelf(m.el, "recent").querySelector(".shelf-error") === null);
  });

  it("every row failing: one calm error with retry", async () => {
    const m = await view({
      responses: {
        "music_assistant.get_library": () => {
          throw timeoutError();
        },
      },
    });
    assert.ok(m.el.shadowRoot!.querySelector("section.shelf") === null);
    const box = $(m.el, ".placeholder.error");
    assert.equal(box.getAttribute("role"), "alert");
    assert.equal(box.querySelector(".title")!.textContent!.trim(), "Entdecken konnte nicht geladen werden");
    const before = libraryCalls(m).length;
    box.querySelector<HTMLButtonElement>(".retry-all")!.click();
    await idle(m.el);
    assert.equal(libraryCalls(m).length - before, before, "every row asked again");
  });

  it("an empty library: a calm hint instead of rows", async () => {
    const m = await view({ responses: { "music_assistant.get_library": libraryResponder({}) } });
    assert.deepEqual(headings(m.el), []);
    const box = $(m.el, ".placeholder.empty");
    assert.equal(box.querySelector(".title")!.textContent!.trim(), "Noch nichts zu entdecken");
  });
});

describe("<massha-discover> actions", T, () => {
  it("shuffle reloads only its row and keeps the tiles until the answer", async () => {
    const hold = { gate: undefined as ReturnType<typeof deferred<void>> | undefined };
    const responder = libraryResponder(noRadio());
    const m = await view({
      responses: {
        "music_assistant.get_library": async (call: ServiceCall) => {
          if (hold.gate) await hold.gate.promise;
          return responder(call);
        },
      },
    });
    const before = tileNames(m.el, "random_albums");
    const shuffle = shelf(m.el, "random_albums").querySelector<HTMLButtonElement>(".shuffle")!;
    assert.equal(shuffle.getAttribute("aria-label"), "Neu mischen: Zufällige Alben");
    assert.ok(shelf(m.el, "added").querySelector(".shuffle") === null, "only random rows");
    assert.ok(shelf(m.el, "favorite_playlists").querySelector(".shuffle"), "favorite playlists come in random order");
    const calls = libraryCalls(m).length;
    hold.gate = deferred<void>();
    shuffle.click();
    await flush(m.el);
    assert.deepEqual(libraryCalls(m).slice(calls).map((d) => [d.media_type, d.order_by]), [["album", "random"]]);
    assert.deepEqual(tileNames(m.el, "random_albums"), before, "old mix stays while the new one loads");
    assert.equal(shuffle.getAttribute("aria-disabled"), "true");
    hold.gate.resolve();
    hold.gate = undefined;
    await idle(m.el);
    assert.notDeepEqual(tileNames(m.el, "random_albums"), before, "a new mix");
    assert.equal(libraryCalls(m).length, calls + 1);
  });

  it("shuffleAll() reloads every random row and nothing else", async () => {
    const m = await view({ responses: { "music_assistant.get_library": libraryResponder(noRadio()) } });
    const calls = libraryCalls(m).length;
    await m.el.shuffleAll();
    await idle(m.el);
    assert.deepEqual(
      libraryCalls(m).slice(calls).map((d) => `${d.media_type}:${d.order_by}`),
      ["album:random", "playlist:random", "artist:random", "album:random_play_count"],
    );
  });

  it("refresh loads every row again and keeps the items meanwhile", async () => {
    const hold = { gate: undefined as ReturnType<typeof deferred<void>> | undefined };
    const responder = libraryResponder(noRadio());
    const m = await view({
      responses: {
        "music_assistant.get_library": async (call: ServiceCall) => {
          if (hold.gate) await hold.gate.promise;
          return responder(call);
        },
      },
    });
    const refresh = $(m.el, ".refresh");
    assert.equal(refresh.getAttribute("aria-label"), "Entdecken aktualisieren");
    const calls = libraryCalls(m).length;
    hold.gate = deferred<void>();
    refresh.click();
    await flush(m.el);
    assert.equal(libraryCalls(m).length, calls * 2);
    assert.equal(tiles(m.el, "added").length, 6, "items stay");
    assert.equal(refresh.getAttribute("aria-disabled"), "true");
    hold.gate.resolve();
    await idle(m.el);
    assert.equal(refresh.getAttribute("aria-disabled"), "false");
  });

  it("show all: only on favorite rows, with the library filter", async () => {
    const m = await view({ responses: { "music_assistant.get_library": libraryResponder(noRadio()) } });
    const buttons = [...m.el.shadowRoot!.querySelectorAll<HTMLButtonElement>(".show-all")];
    assert.deepEqual(
      buttons.map((b) => b.getAttribute("aria-label")),
      ["Alle anzeigen: Favoriten-Playlists"],
      "sorted rows have no show all (the library cannot sort through params.filter yet)",
    );
    buttons[0]!.click();
    assert.deepEqual(m.ctx.opened, [{ tab: "library", params: { filter: { mediaType: "playlist", favorite: true } } }]);
  });

  it("one tab stop per tile row; arrow keys, Home and End move it", async () => {
    const m = await view({ responses: { "music_assistant.get_library": libraryResponder(noRadio()) } });
    const row = tiles(m.el, "added");
    const tabindex = () => row.map((t) => tileButton(t).getAttribute("tabindex"));
    assert.deepEqual(tabindex(), ["0", "-1", "-1", "-1", "-1", "-1"]);
    row[0]!.focus();
    pressInTile(m.el, "ArrowRight");
    await idle(m.el);
    assertSame(m.el.shadowRoot!.activeElement, row[1]!);
    assert.deepEqual(tabindex(), ["-1", "0", "-1", "-1", "-1", "-1"]);
    pressInTile(m.el, "End");
    await idle(m.el);
    assertSame(m.el.shadowRoot!.activeElement, row[5]!);
    pressInTile(m.el, "Home");
    await idle(m.el);
    assertSame(m.el.shadowRoot!.activeElement, row[0]!);
    pressInTile(m.el, "ArrowLeft");
    await idle(m.el);
    assertSame(m.el.shadowRoot!.activeElement, row[0]!, "stays at the start");
  });
});

describe("<massha-discover> radio and hass", T, () => {
  it("the favorite radio row joins once Music Assistant has radio", async () => {
    const m = await view({ responses: { "music_assistant.search": searchResponder() } });
    // Library radio has favorites: the probe finds radio, the row loads.
    assert.deepEqual(headings(m.el), [...ALL_HEADINGS, "Favoriten-Radio"]);
    const radio = libraryCalls(m).filter((d) => d.media_type === "radio");
    assert.deepEqual(radio, [{ config_entry_id: CONFIG_ENTRY_ID, media_type: "radio", favorite: true, order_by: "play_count_desc", limit: ROW_LIMIT }]);
    assert.deepEqual(tileNames(m.el, "favorite_radio"), ["Zeta Radio Nord", "Demo Jazz FM"]);
    shelf(m.el, "favorite_radio").querySelector<HTMLButtonElement>(".show-all")!.click();
    assert.deepEqual(m.ctx.opened.at(-1), { tab: "library", params: { filter: { mediaType: "radio", favorite: true } } });
  });

  it("refresh checks the availability again: radio configured meanwhile joins", async () => {
    let radio = false;
    const library = noRadio();
    const m = await view({
      responses: {
        "music_assistant.get_library": libraryResponder(library),
        "music_assistant.search": (call: ServiceCall) => (radio ? searchResponder({ ...library, radio: demoLibrary().radio })(call) : emptySearch()),
      },
    });
    assert.ok(!headings(m.el).includes("Favoriten-Radio"));
    radio = true;
    library.radio = demoLibrary().radio;
    $(m.el, ".refresh").click();
    await idle(m.el);
    await idle(m.el);
    assert.deepEqual(headings(m.el).at(-1), "Favoriten-Radio");
    assert.equal(m.calls("music_assistant.get_library").filter((c) => c.data?.media_type === "radio" && c.data?.limit === 1).length, 2, "probed twice");
  });

  it("without radio the row is neither asked for nor shown", async () => {
    const m = await view({
      responses: { "music_assistant.get_library": libraryResponder(noRadio()), "music_assistant.search": () => emptySearch() },
    });
    assert.ok(!headings(m.el).includes("Favoriten-Radio"));
    assert.equal(libraryCalls(m).filter((d) => d.media_type === "radio").length, 0);
  });

  it("player updates neither reload nor redraw; the language redraws without loading", async () => {
    const m = await view({ responses: { "music_assistant.get_library": libraryResponder(noRadio()) } });
    const calls = m.calls("music_assistant.get_library").length;
    const target = m.el as unknown as { render: () => unknown };
    const original = target.render.bind(m.el);
    let renders = 0;
    target.render = () => {
      renders += 1;
      return original();
    };
    const base = m.hass;
    m.el.hass = { ...base, states: withState(base.states, "media_player.living_room", "paused") };
    await idle(m.el);
    assert.equal(renders, 0);
    m.el.hass = fakeHass({ language: "en", responses: { "music_assistant.get_library": libraryResponder(noRadio()) } });
    await idle(m.el);
    assert.equal(renders, 1);
    assert.equal(m.calls("music_assistant.get_library").length, calls, "no reload");
    assert.deepEqual(headings(m.el).slice(0, 3), ["Recently played", "Most played tracks", "New in your library"]);
    assert.equal($(m.el, ".refresh").getAttribute("aria-label"), "Refresh discover");
  });

  it("retries rows once the registry arrives (config entry not resolvable before)", async () => {
    let entry: string | undefined;
    let hass = fakeHass({ language: "de", responses: { "music_assistant.get_library": libraryResponder(noRadio()), "music_assistant.search": () => emptySearch() } });
    const el = document.createElement(TAG) as View;
    Object.assign(el, {
      hass,
      api: new MaApi({ hass: () => hass, configEntryId: () => entry, notify() {} }),
      ctx: recordingCtx(),
      config: validateConfig({ type: "custom:massha-card" }),
      playerId: "media_player.living_room",
    });
    document.body.append(el);
    await idle(el);
    assert.ok(el.shadowRoot!.querySelector(".placeholder.error"), "no config entry yet");
    assert.equal(hass.calls.length, 0);
    entry = CONFIG_ENTRY_ID;
    hass = { ...hass, entities: { ...hass.entities } };
    el.hass = hass;
    await idle(el);
    assert.deepEqual(headings(el), ALL_HEADINGS);
  });

  it("collectionHassRelevant: language and registry only", () => {
    const hass = fakeHass();
    assert.equal(collectionHassRelevant(hass, hass), false);
    assert.equal(collectionHassRelevant(hass, { ...hass, states: withState(hass.states, "media_player.kitchen", "playing") }), false);
    assert.equal(collectionHassRelevant(hass, { ...hass, locale: { language: "de" } }), true);
    assert.equal(collectionHassRelevant(hass, { ...hass, entities: { ...hass.entities } }), true);
    assert.equal(collectionHassRelevant(undefined, hass), true);
  });
});
