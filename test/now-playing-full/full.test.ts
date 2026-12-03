// <massha-now-playing-full>: the full-card player. Interface, dialog and head, every
// control through the api, seeking and volume on release, wide layout and the phone toggle
// between cover and queue, close button and focusInitial(), the states, the tick only while
// visible, no work for other players and the swipe down on the cover.
import "../helpers/dom.ts";
import assert from "node:assert/strict";
import { afterEach, describe, it, mock } from "node:test";
import type { RawQueue } from "../../src/api/types.ts";
import { FULLSCREEN_EVENT, SPEAKERS_EVENT, type ToggleEventDetail } from "../../src/components/events.ts";
import { MasshaPanel } from "../../src/components/panel.ts";
import { MediaPlayerFeature as F } from "../../src/core/features.ts";
import { FULL_COVER_SIZE, MasshaNowPlayingFull, SWIPE_RESET_MS } from "../../src/panel/now-playing-full.ts";
import { MasshaTransport } from "../../src/panel/now-playing-full/transport.ts";
import { assertSame } from "../components/same.ts";
import { $, settle } from "../helpers/dom.ts";
import { fakeHass, withState } from "../helpers/fixtures.ts";
import { T0, flush, mount, queueFixture, queueResponder, type Mounted } from "../helpers/panel-setup.ts";

const TAG = "massha-now-playing-full";
const LIVING = "media_player.living_room";
const ALL_FEATURES = 8320575;

type Full = MasshaNowPlayingFull & { updateComplete: Promise<boolean> };

afterEach(() => {
  mock.timers.reset();
  document.body.innerHTML = "";
});

function text(el: Element, selector: string): string {
  return ($(el, selector).textContent ?? "").replace(/\s+/g, " ").trim();
}

function has(el: Element, selector: string): boolean {
  return Boolean(el.shadowRoot?.querySelector(selector));
}

function shown(el: Element, selector: string): boolean {
  const node = el.shadowRoot?.querySelector(selector);
  return Boolean(node) && !node!.hasAttribute("hidden");
}

function slider(el: Element, cls: string): HTMLElement & { value: number; max: number } {
  return $(el, `massha-slider.${cls}`) as HTMLElement & { value: number; max: number };
}

function fire(target: Element, type: string, value: number): void {
  target.dispatchEvent(new CustomEvent(type, { detail: { value }, bubbles: true, composed: true }));
}

/** Events of one type on the document with the element they left from. */
function events(type: string) {
  const list: { detail: ToggleEventDetail; origin: EventTarget | undefined }[] = [];
  document.body.addEventListener(type, (ev) => list.push({ detail: (ev as CustomEvent<ToggleEventDetail>).detail, origin: ev.composedPath()[0] }));
  return list;
}

/** Living room playing (fixture: position 74 s at T0, duration 214 s, queue item 4 of 12). */
async function full(options: Parameters<typeof mount>[1] & { wide?: boolean } = {}): Promise<Mounted<Full>> {
  const m = await mount<Full>(TAG, options);
  if (options.wide) {
    m.el.wide = true;
    await settle(m.el);
  }
  await flush(m.el);
  await settle(m.el);
  return m;
}

/** A controllable IntersectionObserver (happy-dom has none). */
function fakeObserver() {
  const g = globalThis as unknown as { IntersectionObserver?: unknown };
  const saved = g.IntersectionObserver;
  const callbacks: IntersectionObserverCallback[] = [];
  g.IntersectionObserver = class {
    constructor(cb: IntersectionObserverCallback) {
      callbacks.push(cb);
    }
    observe() {}
    disconnect() {}
  };
  return {
    set(visible: boolean) {
      callbacks.at(-1)!([{ isIntersecting: visible } as IntersectionObserverEntry], {} as IntersectionObserver);
    },
    restore() {
      g.IntersectionObserver = saved;
    },
  };
}

function pointer(target: Element, type: string, y: number, pointerType = "touch", x = 100): void {
  target.dispatchEvent(new PointerEvent(type, { pointerId: 7, pointerType, isPrimary: true, clientX: x, clientY: y, bubbles: true, composed: true }));
}

describe("<massha-now-playing-full> element", () => {
  it("is defined: MasshaPanel properties plus wide (reflected) and speakersOpen", () => {
    assert.equal(customElements.get(TAG), MasshaNowPlayingFull);
    const el = document.createElement(TAG) as Full;
    assert.ok(el instanceof MasshaPanel && el instanceof MasshaTransport);
    const props = MasshaNowPlayingFull.properties as Record<string, { attribute?: unknown; reflect?: boolean; type?: unknown }>;
    for (const key of [...Object.keys(MasshaPanel.properties), "wide", "speakersOpen"]) assert.ok(key in props, key);
    assert.equal(props.wide!.reflect, true);
    assert.equal(props.wide!.type, Boolean);
    assert.equal(el.wide, false);
    assert.equal(el.speakersOpen, false);
  });

  it("is a modal dialog named after the speaker, with a heading", async () => {
    const { el } = await full();
    const dialog = $(el, ".full");
    assert.equal(dialog.getAttribute("role"), "dialog");
    assert.equal(dialog.getAttribute("aria-modal"), "true");
    assert.equal(dialog.getAttribute("aria-label"), "Läuft auf Living Room");
    assert.equal(text(el, "h2.visually-hidden"), "Läuft");
    const en = await full({ language: "en" });
    assert.equal($(en.el, ".full").getAttribute("aria-label"), "Now playing on Living Room");
    const none = await full({ playerId: undefined });
    assert.equal($(none.el, ".full").getAttribute("aria-label"), "Läuft");
  });

  it("head: close (chevron down), speaker name and the queue position", async () => {
    const { el } = await full();
    const close = $(el, ".close");
    assert.equal(close.tagName, "BUTTON");
    assert.equal(close.getAttribute("aria-label"), "Vollbild-Player schließen");
    assert.equal($(el, ".close ha-icon").getAttribute("icon"), "mdi:chevron-down");
    assert.equal(text(el, ".where-name"), "Living Room");
    assert.equal(text(el, ".where-source"), "Titel 4 von 12", "current_index 3 of 12 (MA does not name the playlist)");
    const en = await full({ language: "en" });
    assert.equal(text(en.el, ".where-source"), "Track 4 of 12");
    assert.equal($(en.el, ".close").getAttribute("aria-label"), "Close full-screen player");
  });

  it("head: an external stream shows its source; nothing without a queue answer", async () => {
    const patio = await full({ playerId: "media_player.patio" });
    assert.equal(text(patio.el, ".where-name"), "Patio");
    assert.equal(text(patio.el, ".where-source"), "AirPlay");
    const failing = await full({ responses: { "music_assistant.get_queue": () => Promise.reject(new Error("No active queue found")) } });
    assert.equal(has(failing.el, ".where-source"), false);
  });
});

describe("full player: close and focus", () => {
  it("the close button fires massha-fullscreen { open: false } from itself", async () => {
    const { el } = await full();
    const list = events(FULLSCREEN_EVENT);
    $(el, ".close").click();
    assert.deepEqual(list.map((e) => e.detail), [{ open: false }]);
    assertSame(list[0]!.origin, $(el, ".close"));
  });

  it("focusInitial() and focus() put the focus on Play, or on Close without Play", async () => {
    const { el } = await full();
    el.focusInitial();
    assertSame(el.shadowRoot!.activeElement, $(el, ".play"));
    (document.activeElement as HTMLElement | null)?.blur();
    el.focus();
    assertSame(el.shadowRoot!.activeElement, $(el, ".play"), "focus() does the same");
    const kitchen = await full({ playerId: "media_player.kitchen" });
    kitchen.el.focusInitial();
    assertSame(kitchen.el.shadowRoot!.activeElement, $(kitchen.el, ".close"), "nothing loaded: no Play");
  });
});

describe("full player: media and controls through the api", () => {
  it("shows the large cover (queue image), title with heart, artist · album, the seek bar and times", async () => {
    mock.timers.enable({ apis: ["setInterval", "Date"], now: T0 + 30_000 });
    const m = await full();
    const { el } = m;
    assert.equal(text(el, ".title"), "Night Drive");
    assert.equal(text(el, ".info .sub"), "Demo Artist · Night Drive");
    const cover = $(el, ".art.cover massha-cover") as HTMLElement & { src: string | undefined; size: number };
    assert.equal(cover.src, queueFixture[LIVING]!.current_item!.media_item!.image);
    assert.equal(cover.size, FULL_COVER_SIZE);
    assert.equal(m.calls("music_assistant.get_queue").length, 1, "one shared request for cover, heart and head");
    assert.ok(has(el, ".titles .fav"));
    assert.equal(text(el, ".time.elapsed"), "1:44");
    assert.equal(text(el, ".time.duration"), "3:34");
    assert.equal(slider(el, "seek").max, 214);
  });

  it("previous / play-pause / next / shuffle / repeat / mute call the services of the player", async () => {
    const m = await full();
    const { el } = m;
    assert.equal($(el, ".play").getAttribute("aria-label"), "Pausieren");
    for (const sel of [".previous", ".play", ".next", ".shuffle", ".repeat", ".tools .mute"]) $(el, sel).click();
    await flush(el);
    const calls = m.calls().filter((c) => c.domain === "media_player");
    assert.deepEqual(
      calls.map((c) => c.service),
      ["media_previous_track", "media_play_pause", "media_next_track", "shuffle_set", "repeat_set", "volume_mute"],
    );
    for (const c of calls) assert.deepEqual(c.target, { entity_id: LIVING });
    assert.deepEqual(calls[3]!.data, { shuffle: true });
    assert.deepEqual(calls[4]!.data, { repeat: "one" });
    assert.deepEqual(calls[5]!.data, { is_volume_muted: true });
  });

  it("checks at trigger time: a player that became unavailable is not called", async () => {
    const m = await full();
    m.hass.states = withState(m.hass.states, LIVING, "unavailable");
    $(m.el, ".play").click();
    await flush(m.el);
    assert.equal(m.calls("media_player.media_play_pause").length, 0);
    assert.match(m.apiNotices.at(-1)!.text, /nicht verfügbar/);
  });

  it("seeks only on release and shows the drag value meanwhile", async () => {
    mock.timers.enable({ apis: ["setInterval", "Date"], now: T0 + 30_000 });
    const m = await full();
    const { el } = m;
    const seek = slider(el, "seek");
    fire(seek, "value-input", 150);
    await el.updateComplete;
    assert.equal(m.calls("media_player.media_seek").length, 0, "dragging does not seek");
    assert.equal(text(el, ".time.elapsed"), "2:30");
    fire(seek, "value-change", 160);
    await flush(el);
    assert.deepEqual(m.calls("media_player.media_seek").map((c) => c.data), [{ seek_position: 160 }]);
    mock.timers.tick(1000);
    await el.updateComplete;
    assert.equal(slider(el, "seek").value, 161, "the committed position runs on until the player confirms");
  });

  it("volume only on release", async () => {
    const m = await full();
    const volume = slider(m.el, "volume-slider");
    assert.equal(volume.value, 35);
    fire(volume, "value-input", 60);
    await flush(m.el);
    assert.equal(m.calls("media_player.volume_set").length, 0);
    fire(volume, "value-change", 60);
    await flush(m.el);
    assert.deepEqual(m.calls("media_player.volume_set").map((c) => c.data), [{ volume_level: 0.6 }]);
  });

  it("presses the favorite button; the heart stays one element and keeps the focus", async () => {
    const m = await full();
    const { el } = m;
    const fav = $(el, ".fav");
    fav.focus();
    fav.click();
    await flush(el);
    await settle(el);
    assert.deepEqual(m.calls("button.press").map((c) => c.target), [{ entity_id: "button.living_room_favorite_current_song" }]);
    assertSame($(el, ".fav"), fav);
    assert.equal(fav.getAttribute("aria-label"), "Bereits Favorit");
    assertSame(el.shadowRoot!.activeElement, fav);
  });

  it("already a favorite (shared queue answer): filled, no call", async () => {
    const living = structuredClone(queueFixture[LIVING]!) as RawQueue;
    living.current_item!.media_item!.favorite = true;
    const m = await full({ responses: { "music_assistant.get_queue": queueResponder({ [LIVING]: living }) } });
    assert.equal($(m.el, ".fav ha-icon").getAttribute("icon"), "mdi:heart");
    $(m.el, ".fav").click();
    await flush(m.el);
    assert.equal(m.calls("button.press").length, 0);
  });

  it("hides buttons without the feature (display only)", async () => {
    const m = await full();
    await m.patch(LIVING, undefined, { supported_features: F.PLAY | F.PAUSE });
    const { el } = m;
    assert.ok(has(el, ".play"));
    for (const sel of [".previous", ".next", ".shuffle", ".repeat", ".mute", "massha-slider.volume-slider", "massha-slider.seek"]) {
      assert.equal(has(el, sel), false, `${sel} hidden`);
    }
    assert.equal($(el, "[role=progressbar]").getAttribute("aria-valuemax"), "214", "without SEEK a plain bar");
    await m.patch(LIVING, undefined, { supported_features: ALL_FEATURES, shuffle: undefined, repeat: undefined });
    assert.equal(has(el, ".shuffle"), false);
    assert.equal(has(el, ".repeat"), false);
  });

  it("the speaker button fires massha-speakers from itself; aria-expanded follows speakersOpen", async () => {
    const { el } = await full();
    const button = $(el, ".tools .speaker");
    assert.equal(text(el, ".tools .speaker .pname"), "Living Room");
    assert.equal(button.getAttribute("aria-label"), "Lautsprecher wählen, aktuell: Living Room");
    assert.equal(button.getAttribute("aria-haspopup"), "dialog");
    const list = events(SPEAKERS_EVENT);
    button.click();
    assert.deepEqual(list.map((e) => e.detail), [{ open: true }]);
    assertSame(list[0]!.origin, button);
    el.speakersOpen = true;
    await el.updateComplete;
    assert.equal(button.getAttribute("aria-expanded"), "true");
  });
});

describe("full player: wide layout and the phone toggle", () => {
  it("wide: one shared queue control, pressed by default", async () => {
    const m = await full({ wide: true });
    const { el } = m;
    const toggle = $(el, ".full > .queue-toggle");
    const queueRegion = $(el, "aside.queue");
    assert.ok(el.hasAttribute("wide"), "reflected for the host styles");
    assert.ok($(el, ".full").classList.contains("split"));
    assert.ok(shown(el, "aside.queue"), "queue shown");
    assert.equal(toggle.tagName, "BUTTON");
    assert.equal(toggle.getAttribute("type"), "button");
    assert.equal(toggle.getAttribute("aria-pressed"), "true");
    assert.equal(toggle.getAttribute("aria-label"), "Warteschlange");
    assert.equal(toggle.getAttribute("aria-label"), queueRegion.getAttribute("aria-label"));
    assert.equal(toggle.getAttribute("aria-controls"), queueRegion.id);
    assert.equal(el.shadowRoot!.querySelectorAll(".queue-toggle").length, 1);
    const queue = $(el, "aside.queue massha-queue") as HTMLElement & { playerId?: string; api?: unknown };
    assert.equal(queue.playerId, LIVING);
    assertSame(queue.api, m.api, "the card's api");
    assert.ok(shown(el, ".art.cover"), "and the cover");
  });

  it("wide: hides and restores the split without changing playback, focus or the queue element", async () => {
    const m = await full({ wide: true });
    const { el } = m;
    const toggle = $(el, ".full > .queue-toggle");
    const queue = $(el, "aside.queue massha-queue");
    const cover = $(el, ".art.cover massha-cover");
    const calls = m.calls().slice();
    toggle.focus();
    toggle.click();
    await settle(el);
    assert.equal(toggle.getAttribute("aria-pressed"), "false");
    assert.equal(shown(el, "aside.queue"), false);
    assert.equal($(el, ".full").classList.contains("split"), false);
    assert.equal($(el, ".full").classList.contains("queue-view"), false);
    assert.ok(shown(el, ".art.cover") && shown(el, ".titles"));
    assertSame(el.shadowRoot!.activeElement, toggle);
    assertSame($(el, "aside.queue massha-queue"), queue);
    assert.deepEqual(m.calls(), calls, "hiding the queue does not call any services");

    await m.patch(LIVING, undefined, { volume_level: 0.6 });
    assert.equal(slider(el, "volume-slider").value, 60, "the player still updates");
    assert.equal(shown(el, "aside.queue"), false, "hass updates do not restore the queue");
    assertSame(el.shadowRoot!.activeElement, toggle);

    toggle.click();
    await settle(el);
    assert.equal(toggle.getAttribute("aria-pressed"), "true");
    assert.ok(shown(el, "aside.queue"));
    assert.ok($(el, ".full").classList.contains("split"));
    assertSame($(el, "aside.queue massha-queue"), queue);
    assertSame($(el, ".art.cover massha-cover"), cover);
    assertSame(el.shadowRoot!.activeElement, toggle);
    assert.deepEqual(m.calls(), calls, "restoring the queue does not call any services");
  });

  it("wide visibility is per instance and independent of the phone queue view", async () => {
    const { el } = await full({ wide: true });
    $(el, ".full > .queue-toggle").click();
    await settle(el);
    const other = await full({ wide: true, playerId: "media_player.patio", language: "en" });
    assert.ok(shown(other.el, "aside.queue"), "wide queues start visible even without a Music Assistant source");
    assert.equal($(other.el, ".full > .queue-toggle").getAttribute("aria-label"), "Queue");
    el.wide = false;
    await settle(el);
    assert.equal(el.shadowRoot!.querySelectorAll(".queue-toggle").length, 1);
    $(el, ".full > .queue-toggle").click();
    await settle(el);
    assert.ok(shown(el, "aside.queue"), "phone can show its own queue view");
    el.wide = true;
    await settle(el);
    assert.equal(shown(el, "aside.queue"), false, "wide preference is unchanged");
    assert.ok(shown(el, ".art.cover"));
    el.wide = false;
    await settle(el);
    assert.ok(shown(el, "aside.queue"), "the phone queue view is also retained");
  });

  it("phone: the toggle swaps the cover with the queue and back; the focus stays on it", async () => {
    const { el } = await full();
    assert.equal(has(el, "aside.queue"), false, "the queue is made when first shown");
    const toggle = $(el, ".full > .queue-toggle");
    assert.equal(el.shadowRoot!.querySelectorAll(".queue-toggle").length, 1);
    assert.equal(toggle.getAttribute("aria-label"), "Warteschlange");
    assert.equal(toggle.getAttribute("aria-pressed"), "false");
    toggle.focus();
    toggle.click();
    await settle(el);
    assert.equal(toggle.getAttribute("aria-pressed"), "true");
    assert.ok(shown(el, "aside.queue"));
    assert.equal(shown(el, ".art.cover"), false, "the cover gives way");
    assert.ok($(el, ".full").classList.contains("queue-view"));
    assertSame($(el, ".queue-toggle"), toggle, "one button");
    assertSame(el.shadowRoot!.activeElement, toggle, "focus stays");
    const queue = $(el, "aside.queue massha-queue");
    toggle.click();
    await settle(el);
    assert.equal(toggle.getAttribute("aria-pressed"), "false");
    assert.ok(shown(el, ".art.cover"));
    assert.equal(shown(el, "aside.queue"), false);
    assertSame($(el, "aside.queue massha-queue"), queue, "kept (hidden) with its state");
    toggle.click();
    await settle(el);
    assertSame($(el, "aside.queue massha-queue"), queue, "the same queue again");
  });

  it("switching between phone and wide keeps the cover and the queue element", async () => {
    const { el } = await full();
    $(el, ".queue-toggle").click();
    await settle(el);
    const queue = $(el, "massha-queue");
    const cover = $(el, ".art.cover massha-cover");
    el.wide = true;
    await settle(el);
    assertSame($(el, "massha-queue"), queue);
    assertSame($(el, ".art.cover massha-cover"), cover);
    assert.ok(shown(el, ".art.cover") && shown(el, "aside.queue"), "both shown");
  });

  it("no toggle for an external stream (no MA queue) or without media", async () => {
    const patio = await full({ playerId: "media_player.patio" });
    assert.equal(has(patio.el, ".queue-toggle"), false);
    assert.equal(has(patio.el, ".fav"), false, "no heart either");
    const kitchen = await full({ playerId: "media_player.kitchen" });
    assert.equal(has(kitchen.el, ".queue-toggle"), false);
  });

  it("the queue view ends when the toggle goes (e.g. the source turns external)", async () => {
    const m = await full();
    $(m.el, ".queue-toggle").click();
    await settle(m.el);
    await m.patch(LIVING, undefined, { app_id: "com.apple.tvairplayd", active_queue: null });
    assert.equal(shown(m.el, "aside.queue"), false);
    assert.ok(shown(m.el, ".art.cover"));
  });
});

describe("full player: states", () => {
  it("no speaker selected (and none at all)", async () => {
    const { el } = await full({ playerId: undefined });
    assert.equal(text(el, ".placeholder .title"), "Kein Lautsprecher ausgewählt");
    assert.equal(text(el, ".placeholder .text"), "Wähle über den Lautsprecher-Knopf einen Lautsprecher.");
    assert.equal($(el, ".tools .speaker").getAttribute("aria-label"), "Lautsprecher wählen");
    assert.equal(has(el, ".play"), false);
    assert.equal(text(el, ".where-name"), "Läuft");
    const nobody = fakeHass({ language: "de", states: {} });
    nobody.entities = {};
    const m = await full({ playerId: undefined });
    await m.setHass(nobody);
    assert.equal(text(m.el, ".placeholder .text"), "Keine Music-Assistant-Lautsprecher gefunden");
  });

  it("unavailable: name the speaker; no volume, the speaker button stays", async () => {
    const { el } = await full({ playerId: "media_player.bedroom" });
    assert.equal(text(el, ".placeholder .title"), "Bedroom ist nicht verfügbar");
    assert.equal(has(el, ".volume-slider"), false);
    assert.ok(has(el, ".tools .speaker.unavailable"));
  });

  it("off: Turn on only with TURN_ON", async () => {
    const m = await full();
    await m.patch(LIVING, "off", { supported_features: ALL_FEATURES | F.TURN_ON });
    assert.equal(text(m.el, ".placeholder .title"), "Living Room ist aus");
    $(m.el, ".power-on").click();
    await flush(m.el);
    assert.equal(m.calls("media_player.turn_on").length, 1);
    await m.patch(LIVING, "off", { supported_features: ALL_FEATURES });
    assert.equal(has(m.el, ".power-on"), false, "MA speakers have no TURN_ON");
  });

  it("nothing loaded: 'Open search' closes the player and opens the search", async () => {
    const m = await full({ playerId: "media_player.kitchen" });
    assert.equal(text(m.el, ".placeholder .title"), "Nichts läuft");
    assert.ok(has(m.el, ".volume-slider"), "the volume stays for an idle speaker");
    const list = events(FULLSCREEN_EVENT);
    $(m.el, ".to-search").click();
    assert.deepEqual(list.map((e) => e.detail), [{ open: false }]);
    assert.deepEqual(m.ctx.opened, [{ tab: "search", params: undefined }]);
    const noSearch = await full({ playerId: "media_player.kitchen", config: { tabs: ["library"] } });
    assert.equal(has(noSearch.el, ".to-search"), false);
  });

  it("ready with the last medium: 'Bereit · …', Play, no seek bar and no tick", async () => {
    mock.timers.enable({ apis: ["setInterval", "Date"], now: T0 });
    const { el } = await full({ playerId: "media_player.studio" });
    assert.equal(text(el, ".title"), "Quiet Morning");
    assert.match(text(el, ".info .sub"), /^Bereit · The Placeholders/);
    assert.equal($(el, ".play").getAttribute("aria-label"), "Abspielen");
    assert.equal(has(el, ".progress"), false);
    assert.equal(el.ticking, false);
  });

  it("AirPlay without a MA queue: cover from entity_picture, controls stay, no queue request", async () => {
    const m = await full({ playerId: "media_player.patio" });
    assert.equal(m.calls("music_assistant.get_queue").length, 0);
    assert.ok(has(m.el, ".play"));
    assert.equal(text(m.el, ".title"), "Sunday Talk");
  });
});

describe("full player: tick only while visible, no work for other players", () => {
  it("ticks while playing; stops when paused, hidden or disconnected", async () => {
    mock.timers.enable({ apis: ["setInterval", "Date"], now: T0 + 30_000 });
    const m = await full();
    const { el } = m;
    assert.equal(el.ticking, true);
    mock.timers.tick(2000);
    await el.updateComplete;
    assert.equal(text(el, ".time.elapsed"), "1:46");
    await m.patch(LIVING, "paused", { media_position: 106, media_position_updated_at: new Date(T0 + 32_000).toISOString() });
    assert.equal(el.ticking, false, "paused");
    await m.patch(LIVING, "playing", { media_position_updated_at: new Date(T0 + 32_000).toISOString() });
    assert.equal(el.ticking, true);
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    try {
      document.dispatchEvent(new Event("visibilitychange"));
      assert.equal(el.ticking, false, "document hidden");
    } finally {
      delete (document as unknown as Record<string, unknown>).visibilityState;
    }
    document.dispatchEvent(new Event("visibilitychange"));
    assert.equal(el.ticking, true);
    el.remove();
    assert.equal(el.ticking, false, "disconnected (overlay closed)");
  });

  it("stops while out of view (VisibilityTracker) and shows the current position again", async () => {
    mock.timers.enable({ apis: ["setInterval", "Date"], now: T0 + 30_000 });
    const io = fakeObserver();
    try {
      const { el } = await full();
      assert.equal(el.ticking, true);
      io.set(false);
      assert.equal(el.ticking, false, "out of view");
      mock.timers.tick(10_000);
      io.set(true);
      assert.equal(el.ticking, true, "back in view");
      await el.updateComplete;
      assert.equal(text(el, ".time.elapsed"), "1:54");
    } finally {
      io.restore();
    }
  });

  it("another player's update does not render; the own player and hass.services do", async () => {
    const m = await full();
    const { el } = m;
    let renders = 0;
    const target = el as unknown as { render: () => unknown };
    const original = target.render.bind(el);
    target.render = () => {
      renders += 1;
      return original();
    };
    const base = m.hass;
    const other = { ...base, states: withState(base.states, "media_player.kitchen", "playing", { media_title: "Elsewhere" }) };
    el.hass = other;
    await settle(el);
    assert.equal(renders, 0, "kitchen changed: no render");
    el.hass = { ...other, services: {} };
    await settle(el);
    assert.equal(renders, 1, "services (the queue's full list appears later)");
    el.hass = { ...other, states: withState(other.states, LIVING, "paused") };
    await settle(el);
    assert.equal(renders, 2, "own player");
    assert.equal($(el, ".play").getAttribute("aria-label"), "Abspielen");
  });
});

describe("full player: swipe down on the cover", () => {
  it("a long downward touch drag follows the finger and closes", async () => {
    const { el } = await full();
    // After mounting: settle() waits with setTimeout(0).
    mock.timers.enable({ apis: ["setTimeout"] });
    const art = $(el, ".art.cover");
    const list = events(FULLSCREEN_EVENT);
    pointer(art, "pointerdown", 100);
    pointer(art, "pointermove", 180);
    assert.equal(($(el, ".full") as HTMLElement).style.transform, "translateY(80px)", "follows the finger");
    pointer(art, "pointermove", 260);
    pointer(art, "pointerup", 260);
    assert.deepEqual(list.map((e) => e.detail), [{ open: false }]);
    assertSame(list[0]!.origin, $(el, ".close"), "like the close button");
    mock.timers.tick(SWIPE_RESET_MS);
    assert.equal(($(el, ".full") as HTMLElement).style.transform, "", "offset cleared once the shell slid it away");
  });

  it("a short drag snaps back; sideways or upward drags and the mouse do nothing", async () => {
    const { el } = await full();
    const art = $(el, ".art.cover");
    const list = events(FULLSCREEN_EVENT);
    const fullEl = $(el, ".full") as HTMLElement;
    // Below the flick distance (synthetic events come within a millisecond: any longer drag
    // would count as a flick).
    pointer(art, "pointerdown", 100);
    pointer(art, "pointermove", 120);
    assert.equal(fullEl.style.transform, "translateY(20px)");
    pointer(art, "pointerup", 120);
    assert.equal(fullEl.style.transform, "", "snapped back");
    assert.ok(fullEl.classList.contains("snap"), "with the snap transition");
    pointer(art, "pointerdown", 100, "touch", 100);
    pointer(art, "pointermove", 200, "touch", 300);
    assert.equal(fullEl.style.transform, "", "sideways does not follow");
    pointer(art, "pointerup", 200, "touch", 300);
    pointer(art, "pointerdown", 300);
    pointer(art, "pointerup", 100);
    pointer(art, "pointerdown", 100, "mouse");
    pointer(art, "pointermove", 400, "mouse");
    pointer(art, "pointerup", 400, "mouse");
    assert.equal(list.length, 0);
  });

  it("the cover area takes vertical touch drags (touch-action), the queue keeps scrolling", () => {
    const css = (MasshaNowPlayingFull.styles as unknown[])
      .flat(10)
      .map((s) => (s as { cssText: string }).cssText)
      .join("\n");
    assert.match(css, /\.art\.cover \{[^}]*touch-action: none;/);
    assert.doesNotMatch(css, /\.queue[^{]*\{[^}]*touch-action/);
  });
});

describe("full player: language", () => {
  it("English texts", async () => {
    const kitchen = await full({ playerId: "media_player.kitchen", language: "en" });
    assert.equal(text(kitchen.el, ".placeholder .title"), "Nothing playing");
    assert.equal(text(kitchen.el, ".to-search"), "Open search");
    const studio = await full({ playerId: "media_player.studio", language: "en" });
    assert.match(text(studio.el, ".info .sub"), /^Ready · /);
    assert.equal($(studio.el, ".queue-toggle").getAttribute("aria-label"), "Queue");
  });

  it("uses separate directions for the media title and artist/album line", async () => {
    const { el } = await full({ language: "ar" });
    assert.equal($(el, ".titles .title").getAttribute("dir"), "auto");
    assert.equal($(el, ".titles .sub").getAttribute("dir"), "auto");
    assert.equal($(el, ".titles").hasAttribute("dir"), false, "favorite control keeps the card direction");
  });

  it("a new hass object with another language re-renders", async () => {
    const m = await full();
    await m.setHass(fakeHass({ language: "en", responses: { "music_assistant.get_queue": queueResponder() } }));
    assert.equal($(m.el, ".full").getAttribute("aria-label"), "Now playing on Living Room");
  });
});
