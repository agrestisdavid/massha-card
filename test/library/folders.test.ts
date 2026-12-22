// Folders view: Music Assistant's browse tree through Home Assistant's browse_media.
import "../helpers/dom.ts";
import assert from "node:assert/strict";
import { after, afterEach, before, describe, it } from "node:test";
import type { RawBrowseItem } from "../../src/api/types.ts";
import type { MasshaMediaRow } from "../../src/components/media-row.ts";
import type { MasshaCard } from "../../src/massha-card.ts";
import type { MasshaFolders } from "../../src/views/folders.ts";
import { BROWSE_ROOT, FOLDER_PAGE, NoPlayerError, loadFolder } from "../../src/views/library/detail.ts";
import { PAGE_SIZE, targetFromItem } from "../../src/views/library/model.ts";
import { assertSame } from "../components/same.ts";
import { $ } from "../helpers/dom.ts";
import { fakeHass, fixture, type FakeHass, type FakeHassOptions } from "../helpers/fixtures.ts";
import { contentView, deepActive, deepSettle, installResizeObserver, key, mountCard, restoreResizeObserver } from "../panel-layout/helpers.ts";
import { apiFor, browseResponder, deferred } from "./helpers.ts";

const tree = fixture<{ root: RawBrowseItem; folders: Record<string, RawBrowseItem> }>("ma/browse-tree.json");
const id = (path: string, name: string) => JSON.stringify([path, name]);
const SOUNDSCAPES = id("soundscapes://", "Soundscapes");
const RAIN = id("soundscapes://browse/rain", "Rain");
const LIVING = "media_player.living_room";
const KITCHEN = "media_player.kitchen";

type Browse = { type: string; [key: string]: unknown };

/** browse_media of HA 2027.1 (`folders`), or of a release without the browse tree. */
function browse(folders = true) {
  return (msg: Browse): unknown => {
    if (msg.media_content_id === undefined) {
      return folders ? tree.root : { ...tree.root, children: tree.root.children!.filter((c) => c.media_content_type !== "folder") };
    }
    if (msg.media_content_type !== "folder") return browseResponder(msg);
    const page = folders ? tree.folders[String(msg.media_content_id)] : undefined;
    if (!page) throw new Error(`Media not found: ${msg.media_content_id}`);
    return page;
  };
}

function hassWith(options: FakeHassOptions = {}, version = "2027.1.0"): FakeHass {
  return Object.assign(fakeHass({ language: "de", ws: browse(), ...options }), { config: { version } });
}

before(installResizeObserver);
after(restoreResizeObserver);
afterEach(() => {
  document.body.innerHTML = "";
});

/** The whole card on its Folders tab, so events take their real way to the services. */
async function mountFolders(hass = hassWith()) {
  const { el: card } = await mountCard({ tabs: ["library", "folders"], default_tab: "folders", entity: LIVING }, 1400, hass);
  await deepSettle(card);
  return { card, view: contentView(card) as MasshaFolders, hass };
}

const shown = (view: MasshaFolders) =>
  [...view.shadowRoot!.querySelectorAll<MasshaMediaRow>(`${view.detail ? ".detail" : ".overview"} massha-media-row`)];
const names = (view: MasshaFolders) => shown(view).map((row) => row.item!.name);
const button = (row: MasshaMediaRow, selector = ".main") => row.shadowRoot!.querySelector<HTMLButtonElement>(selector);

async function open(card: MasshaCard, view: MasshaFolders, ...path: string[]): Promise<void> {
  for (const name of path) {
    const row = shown(view).find((r) => r.item!.name === name);
    assert.ok(row, `${name} is listed`);
    button(row)!.click();
    await deepSettle(card);
  }
}

const requests = (hass: FakeHass) => hass.wsCalls.map(({ entity_id, media_content_id }) => [entity_id, media_content_id]);
const plays = (hass: FakeHass) => hass.calls.filter((c) => c.service === "play_media").map(({ data, target }) => ({ data, target }));

describe("loadFolder", () => {
  const load = (ws: (msg: Browse) => unknown, target = BROWSE_ROOT) => loadFolder(apiFor(() => fakeHass({ ws })), KITCHEN, target);
  const soundscapes = async () => targetFromItem((await load(browse())).items.find((i) => i.name === "Soundscapes")!)!;

  it("root: only Music Assistant's sources, without the library folders and HA's own media sources", async () => {
    const root = await load(browse());
    assert.deepEqual(root.items.map((i) => [i.name, i.mediaType, i.uri]), [
      ["Apple Music", "folder", id("apple_music--demo1234://", "Apple Music")],
      ["Music files", "folder", id("filesystem_local--demo5678://", "Music files")],
      ["Soundscapes", "folder", SOUNDSCAPES],
      ["Live sources", "folder", id("live_sources://", "Live sources")],
    ]);
    assert.ok(root.items.every((i) => i.image === undefined), "HA's brand logo needs a token");
    assert.deepEqual((await load(browse(false))).items, [], "older Home Assistant: no browse tree");
  });

  it("keeps a playable item in the root", async () => {
    const station = tree.folders[RAIN]!.children![0]!;
    const root = await load(() => ({ ...tree.root, children: [...tree.root.children!, station] }));
    assert.equal(root.items.at(-1)!.uri, "soundscapes://radio/RAIN1");
  });

  it("tells when Music Assistant sent only the first page (one entry is the way back up)", async () => {
    const station = tree.folders[RAIN]!.children![0]!;
    const page = (count: number) => () => ({
      ...tree.folders[RAIN]!,
      children: Array.from({ length: count }, (_, i) => ({ ...station, media_content_id: `soundscapes://radio/${i}` })),
    });
    const target = await soundscapes();
    assert.equal((await load(page(FOLDER_PAGE - 1), target)).cut, true);
    assert.equal((await load(page(FOLDER_PAGE - 2), target)).cut, false);
  });

  it("needs a player", async () => {
    const hass = fakeHass({ ws: browse() });
    await assert.rejects(loadFolder(apiFor(() => hass), undefined, BROWSE_ROOT), NoPlayerError);
    assert.equal(hass.wsCalls.length, 0);
  });
});

describe("<massha-folders> navigation", () => {
  it("lists the sources, goes down by the folder ids and back up without loading again", async () => {
    const { card, view, hass } = await mountFolders();
    assert.equal($(view, "h2").textContent, "Ordner");
    assert.deepEqual([...hass.wsCalls], [{ type: "media_player/browse_media", entity_id: LIVING }], "the root has no id");
    assert.ok(!hass.calls.some((c) => c.service === "get_library" && c.data!.limit === PAGE_SIZE), "the library list is not loaded");
    assert.deepEqual(names(view), ["Apple Music", "Music files", "Soundscapes", "Live sources"]);

    const opener = shown(view)[2]!;
    await open(card, view, "Soundscapes");
    assert.deepEqual(hass.wsCalls[1], { type: "media_player/browse_media", entity_id: LIVING, media_content_id: SOUNDSCAPES, media_content_type: "folder" });
    assert.deepEqual(names(view), ["Fire", "Rain", "Water"]);
    assert.equal($(view, ".back").getAttribute("aria-label"), "Zurück zu Ordner");
    assertSame(deepActive(), $(view, ".back"));

    await open(card, view, "Rain");
    assert.equal(hass.wsCalls[2]!.media_content_id, RAIN);
    assert.equal($(view, ".detail").getAttribute("aria-label"), "Ordner: Rain");
    assert.equal($(view, ".detail h2 bdi").textContent, "Rain", "a foreign name keeps the side of the layout");
    assert.equal($(view, ".back").getAttribute("aria-label"), "Zurück zu Soundscapes");
    assert.deepEqual(names(view), ["Rain on a Tent", "Tin Roof", "Distant Thunder"]);

    $(view, ".back").click();
    await deepSettle(card);
    assert.deepEqual(names(view), ["Fire", "Rain", "Water"]);
    key(deepActive()!, "Escape");
    await deepSettle(card);
    assert.deepEqual(names(view), ["Apple Music", "Music files", "Soundscapes", "Live sources"]);
    assertSame(deepActive(), button(opener));
    assert.equal(hass.wsCalls.length, 3);
    assert.equal(plays(hass).length, 0, "browsing never starts playback");
  });

  it("keeps the open folder while another tab is shown", async () => {
    const { card, view } = await mountFolders();
    await open(card, view, "Soundscapes", "Rain");
    card.ctx.openTab("library");
    await deepSettle(card);
    card.ctx.openTab("folders");
    await deepSettle(card);
    assertSame(contentView(card), view);
    assert.equal(view.detail!.target.name, "Rain");
  });

  it("opens an album in place, also through its menu; Back leads to the folder", async () => {
    const { card, view } = await mountFolders();
    await open(card, view, "Apple Music", "Albums");
    assert.deepEqual(shown(view).map((r) => [r.item!.name, r.item!.subtitle]), [["Night Drive", "Demo Artist"], ["Blue Hours", "The Placeholders"]]);
    for (const how of ["tap", "menu"]) {
      if (how === "tap") await open(card, view, "Night Drive");
      else {
        button(shown(view)[0]!, ".more")!.click();
        await deepSettle(card);
        const actions = [...card.shadowRoot!.querySelector("massha-play-menu")!.shadowRoot!.querySelectorAll<HTMLElement>("[role=menuitem]")];
        actions.find((a) => a.textContent!.trim() === "Öffnen")!.click();
        await deepSettle(card);
      }
      assert.equal(card.panelNav, "folders", how);
      assert.deepEqual(names(view), ["Night Drive", "City Lights", "Neon Rain", "Last Exit"], how);
      $(view, ".back").click();
      await deepSettle(card);
      assert.equal(view.detail!.target.name, "Albums", how);
    }
  });
});

describe("<massha-folders> playback", () => {
  it("a tap plays a browse-only station on the selected speaker", async () => {
    const { card, view, hass } = await mountFolders();
    await open(card, view, "Soundscapes", "Rain");
    assert.equal(shown(view)[0]!.shadowRoot!.querySelector(".sub-text")!.textContent, "Radio");
    await open(card, view, "Rain on a Tent");
    const played = { data: { media_id: "soundscapes://radio/RAIN1", media_type: "radio", enqueue: "play" }, target: { entity_id: LIVING } };
    assert.deepEqual(plays(hass), [played]);
    card.ctx.selectPlayer(KITCHEN);
    await deepSettle(card);
    button(shown(view)[0]!, ".play")!.click();
    await deepSettle(card);
    assert.deepEqual(plays(hass), [played, { ...played, target: { entity_id: KITCHEN } }]);
  });

  it("the menu queues an item", async () => {
    const { card, view, hass } = await mountFolders();
    await open(card, view, "Soundscapes", "Fire");
    button(shown(view)[0]!, ".more")!.click();
    await deepSettle(card);
    const actions = [...card.shadowRoot!.querySelector("massha-play-menu")!.shadowRoot!.querySelectorAll<HTMLElement>("[role=menuitem]")];
    actions.find((a) => a.textContent!.trim() === "Anhängen")!.click();
    await deepSettle(card);
    assert.deepEqual(plays(hass).map((p) => p.data), [{ media_id: "soundscapes://radio/FIRE", media_type: "radio", enqueue: "add" }]);
  });

  it("names the types HA has no media class for; an unknown one plays without a type", async () => {
    const { card, view, hass } = await mountFolders();
    await open(card, view, "Music files");
    assert.deepEqual(shown(view).map((r) => [r.item!.name, r.item!.mediaType]), [
      ["Field recordings", "folder"],
      ["Empty", "folder"],
      ["Night Drive", "track"],
      ["The Demo Chronicles", "audiobook"],
      ["Pilot", "podcast_episode"],
    ]);
    $(view, ".back").click();
    await deepSettle(card);
    await open(card, view, "Live sources", "Record player");
    assert.deepEqual(plays(hass).map((p) => p.data), [{ media_id: "demo_player://audio_source/line_in", enqueue: "play" }]);
  });

  it("folders offer neither play nor a menu", async () => {
    const { view } = await mountFolders();
    for (const row of shown(view)) {
      assertSame(button(row, ".play"), null);
      assertSame(button(row, ".more"), null);
    }
  });
});

describe("<massha-folders> states", () => {
  it("an older Home Assistant: explains what is missing instead of an empty list", async () => {
    const { view } = await mountFolders(hassWith({ ws: browse(false) }, "2026.12.3"));
    const state = $(view, ".overview .state");
    assert.equal(state.querySelector(".title")!.textContent, "Ordner sind noch nicht verfügbar");
    assert.equal(state.querySelector(".text")!.textContent, "Für die Ordner von Music Assistant braucht es Home Assistant 2027.1 oder neuer.");
    assertSame(view.shadowRoot!.querySelector(".refresh"), null);
  });

  it("no sources, or an empty folder: nothing here", async () => {
    const none = await mountFolders(hassWith({ ws: browse(false) }));
    assert.equal($(none.view, ".overview .state .title").textContent, "Noch nichts da");
    document.body.innerHTML = "";
    const { card, view } = await mountFolders();
    await open(card, view, "Music files", "Empty");
    assert.equal($(view, ".detail .state .title").textContent, "Noch nichts da");
  });

  it("a folder that fails can be tried again; Back still works", async () => {
    let fail = true;
    const { card, view } = await mountFolders(hassWith({
      ws: (msg) => {
        if (fail && msg.media_content_id === SOUNDSCAPES) throw new Error("Login failed");
        return browse()(msg);
      },
    }));
    await open(card, view, "Soundscapes");
    assert.match($(view, ".detail .error").textContent!, /Soundscapes konnte nicht geladen werden\s+Login failed/);
    fail = false;
    $(view, ".detail .retry").click();
    await deepSettle(card);
    assert.deepEqual(names(view), ["Fire", "Rain", "Water"]);
    $(view, ".back").click();
    await deepSettle(card);
    assert.equal(view.detail, undefined);
  });

  it("refresh loads the shown folder again and keeps its entries meanwhile", async () => {
    const answer = deferred<unknown>();
    let slow = false;
    const { card, view, hass } = await mountFolders(hassWith({ ws: (msg) => (slow ? answer.promise : browse()(msg)) }));
    await open(card, view, "Soundscapes");
    slow = true;
    $(view, ".detail .refresh").click();
    await deepSettle(card);
    assert.deepEqual(names(view), ["Fire", "Rain", "Water"]);
    assert.equal($(view, ".detail .list").getAttribute("aria-busy"), "true");
    answer.resolve({ ...tree.folders[SOUNDSCAPES]!, children: tree.folders[SOUNDSCAPES]!.children!.slice(1) });
    await deepSettle(card);
    assert.deepEqual(names(view), ["Rain", "Water"]);
    assert.deepEqual(requests(hass).map(([, folder]) => folder), [undefined, SOUNDSCAPES, SOUNDSCAPES]);
  });

  it("follows the selected speaker, whose live sources Music Assistant lists", async () => {
    const { card, view, hass } = await mountFolders();
    const live = id("live_sources://", "Live sources");
    await open(card, view, "Live sources");
    card.ctx.selectPlayer(KITCHEN);
    await deepSettle(card);
    assert.deepEqual(requests(hass).slice(2), [[KITCHEN, live]], "only the shown level");
    $(view, ".back").click();
    await deepSettle(card);
    assert.deepEqual(requests(hass).slice(3), [[KITCHEN, undefined]], "the root when it is shown again");
    // Unavailable: another speaker answers for browse, nothing to load for it twice.
    card.ctx.selectPlayer(LIVING);
    await deepSettle(card);
    card.ctx.selectPlayer(LIVING);
    await deepSettle(card);
    assert.equal(hass.wsCalls.length, 5);
  });

  it("notes that a very long folder is cut", async () => {
    const station = tree.folders[RAIN]!.children![0]!;
    const children = Array.from({ length: FOLDER_PAGE - 1 }, (_, i) => ({ ...station, media_content_id: `soundscapes://radio/${i}` }));
    const { card, view } = await mountFolders(hassWith({
      ws: (msg) => (msg.media_content_id === SOUNDSCAPES ? { ...tree.folders[SOUNDSCAPES], children } : browse()(msg)),
    }));
    await open(card, view, "Soundscapes");
    assert.equal($(view, ".detail .note").textContent!.trim(), "Nur die ersten 499 Einträge werden angezeigt.");
  });
});
