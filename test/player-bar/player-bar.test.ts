// Controls, state synchronization and modal triggers of the two player bar variants.
import "../helpers/dom.ts";
import assert from "node:assert/strict";
import { afterEach, describe, it, mock } from "node:test";
import type { RawQueue } from "../../src/api/types.ts";
import { FULLSCREEN_EVENT, SPEAKERS_EVENT, type ToggleEventDetail } from "../../src/components/events.ts";
import { MasshaPanel } from "../../src/components/panel.ts";
import { MediaPlayerFeature as F } from "../../src/core/features.ts";
import { MasshaTransport } from "../../src/panel/now-playing-full/transport.ts";
import { MasshaPlayerBar } from "../../src/panel/player-bar.ts";
import { assertSame } from "../components/same.ts";
import { $, settle } from "../helpers/dom.ts";
import { withState } from "../helpers/fixtures.ts";
import { T0, flush, mount, queueFixture, queueResponder, type Mounted } from "../helpers/panel-setup.ts";

const TAG = "massha-player-bar";
const LIVING = "media_player.living_room";
const ALL_FEATURES = 8320575;

type Bar = MasshaPlayerBar & { updateComplete: Promise<boolean> };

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

function slider(el: Element, cls: string): HTMLElement & { value: number; max: number } {
  return $(el, `massha-slider.${cls}`) as HTMLElement & { value: number; max: number };
}

/** massha-fullscreen events on the document with the element they left from. */
function fullscreenEvents() {
  const events: { detail: ToggleEventDetail; origin: EventTarget | undefined }[] = [];
  document.body.addEventListener(FULLSCREEN_EVENT, (ev) => events.push({ detail: (ev as CustomEvent<ToggleEventDetail>).detail, origin: ev.composedPath()[0] }));
  return events;
}

function fire(target: Element, type: string, value: number): void {
  target.dispatchEvent(new CustomEvent(type, { detail: { value }, bubbles: true, composed: true }));
}

/** Living room playing (fixture: position 74 s at T0, duration 214 s). */
function bar(options: Parameters<typeof mount>[1] = {}): Promise<Mounted<Bar>> {
  return mount<Bar>(TAG, options);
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

describe("<massha-player-bar> element", () => {
  it("is defined and keeps the MasshaPanel properties plus speakersOpen and variant", () => {
    assert.equal(customElements.get(TAG), MasshaPlayerBar);
    const el = document.createElement(TAG) as Bar;
    assert.ok(el instanceof MasshaPanel && el instanceof MasshaTransport);
    const props = MasshaPlayerBar.properties as Record<string, { attribute?: unknown; reflect?: boolean }>;
    for (const key of [...Object.keys(MasshaPanel.properties), "speakersOpen", "variant"]) {
      assert.ok(key in props, key);
    }
    assert.equal(props.speakersOpen!.attribute, false);
    assert.equal(props.variant!.reflect, true, "variant is reflected for the host styles");
    assert.equal(el.speakersOpen, false);
    assert.equal(el.variant, "bar");
  });

  it("is one landmark region named in de and en", async () => {
    const m = await bar();
    assert.equal($(m.el, ".bar").getAttribute("role"), "region");
    assert.equal($(m.el, ".bar").getAttribute("aria-label"), "Wiedergabe");
    const en = await bar({ language: "en" });
    assert.equal($(en.el, ".bar").getAttribute("aria-label"), "Playback");
  });
});

describe("player bar: now playing", () => {
  it("shows cover, title and artist · album in one button that opens the full-screen player", async () => {
    mock.timers.enable({ apis: ["setInterval", "Date"], now: T0 + 30_000 });
    const m = await bar();
    const { el } = m;
    assert.equal(text(el, ".title"), "Night Drive");
    assert.equal(text(el, ".sub"), "Demo Artist · Night Drive");
    assert.ok(has(el, "button.open massha-cover"), "the cover is part of the button");
    const open = $(el, "button.open");
    // The visible text comes first in the name (label in name, WCAG 2.5.3).
    assert.equal(open.getAttribute("aria-label"), "Night Drive · Demo Artist · Night Drive – Vollbild-Player öffnen");
    const events = fullscreenEvents();
    open.click();
    assert.deepEqual(events.map((e) => e.detail), [{ open: true }]);
    assertSame(events[0]!.origin, open, "leaves from the button (the focus can return there)");
    assert.deepEqual(m.ctx.opened, [], "no openTab any more");
    const en = await bar({ language: "en" });
    assert.equal($(en.el, "button.open").getAttribute("aria-label"), "Night Drive · Demo Artist · Night Drive – open full-screen player");
  });

  it("uses the media text direction in both bars, independent of the ready status", async () => {
    const m = await bar({ playerId: "media_player.studio", language: "ar" });
    for (const variant of ["bar", "mini"] as const) {
      m.el.variant = variant;
      await settle(m.el);
      assert.equal($(m.el, ".title").getAttribute("dir"), "auto");
      assert.equal($(m.el, ".sub").getAttribute("dir"), "auto");
      assert.ok($(m.el, ".sub bdi").textContent?.trim(), "the localized status is isolated");
    }
  });

  it("the cover button works with the keyboard: a real, focusable button", async () => {
    const { el } = await bar();
    const open = $(el, "button.open") as HTMLButtonElement;
    assert.equal(open.tagName, "BUTTON");
    assert.equal(open.type, "button");
    open.focus();
    assertSame(el.shadowRoot!.activeElement, open);
    const events = fullscreenEvents();
    // Enter and Space on a button produce a click.
    open.click();
    assert.equal(events.length, 1);
  });

  it("a tap on the bar surface opens the full-screen player; buttons and sliders do not", async () => {
    const m = await bar();
    const { el } = m;
    const events = fullscreenEvents();
    $(el, ".center").click();
    $(el, ".side").click();
    assert.equal(events.length, 2, "empty parts of the bar");
    assertSame(events[0]!.origin, $(el, "button.open"), "from the cover button, the keyboard twin");
    for (const sel of [".play", ".next", ".previous", ".shuffle", ".repeat", ".fav", ".speaker", ".vol-inline .mute"]) $(el, sel).click();
    $(el, "massha-slider.seek").click();
    $(el, "massha-slider.volume-slider").click();
    (slider(el, "seek").shadowRoot!.querySelector(".slider") as HTMLElement | null)?.click();
    await flush(el);
    assert.equal(events.length, 2, "controls keep their own job");
    el.openVolume();
    await settle(el);
    $(el, ".vol-pop").click();
    assert.equal(events.length, 2, "the volume pop-over is a dialog of its own");
  });

  it("opens from every view (nothing playing, no speaker)", async () => {
    const kitchen = await bar({ playerId: "media_player.kitchen" });
    const events = fullscreenEvents();
    $(kitchen.el, "button.open").click();
    const none = await bar({ playerId: undefined });
    $(none.el, ".bar").click();
    assert.deepEqual(events.map((e) => e.detail), [{ open: true }, { open: true }]);
    assert.equal($(kitchen.el, "button.open").getAttribute("aria-label"), "Nichts läuft · Suche Musik und spiele sie auf Kitchen ab. – Vollbild-Player öffnen");
  });

  it("cover: the shared queue image of the current medium (one get_queue per medium)", async () => {
    const m = await bar();
    await flush(m.el);
    await settle(m.el);
    assert.equal(m.calls("music_assistant.get_queue").length, 1);
    const cover = $(m.el, "button.open massha-cover") as HTMLElement & { src: string | undefined };
    assert.equal(cover.src, queueFixture[LIVING]!.current_item!.media_item!.image);
    await m.patch(LIVING, undefined, { volume_level: 0.5 });
    assert.equal(m.calls("music_assistant.get_queue").length, 1, "volume changes do not ask again");
  });

  it("idle with the last medium: 'Ready · …', Play, no seek bar and no timer", async () => {
    mock.timers.enable({ apis: ["setInterval", "Date"], now: T0 });
    const m = await bar({ playerId: "media_player.studio" });
    const { el } = m;
    assert.equal(text(el, ".title"), "Quiet Morning");
    assert.match(text(el, ".sub"), /^Bereit · /);
    assert.equal($(el, ".play").getAttribute("aria-label"), "Abspielen");
    assert.equal(has(el, ".progress"), false);
    assert.equal(el.ticking, false);
  });

  it("nothing loaded, unavailable, off and no player: calm text, no transport", async () => {
    const kitchen = await bar({ playerId: "media_player.kitchen" });
    assert.equal(text(kitchen.el, ".title"), "Nichts läuft");
    assert.equal(has(kitchen.el, ".controls"), false);
    assert.equal(has(kitchen.el, ".fav"), false);
    assert.ok(has(kitchen.el, ".vol-inline"), "volume stays for an idle speaker");

    const bedroom = await bar({ playerId: "media_player.bedroom" });
    assert.equal(text(bedroom.el, ".title"), "Bedroom ist nicht verfügbar");
    assert.equal(has(bedroom.el, ".controls"), false);
    assert.equal(has(bedroom.el, ".vol-inline"), false);

    const none = await bar({ playerId: undefined });
    assert.equal(text(none.el, ".title"), "Kein Lautsprecher ausgewählt");
    assert.equal($(none.el, ".speaker").getAttribute("aria-label"), "Lautsprecher wählen");

    const m = await bar();
    await m.patch(LIVING, "off", { supported_features: ALL_FEATURES | F.TURN_ON });
    assert.equal(text(m.el, ".title"), "Living Room ist aus");
    $(m.el, ".power-on").click();
    await flush(m.el);
    assert.equal(m.calls("media_player.turn_on").length, 1);
    await m.patch(LIVING, "off", { supported_features: ALL_FEATURES });
    assert.equal(has(m.el, ".power-on"), false, "MA speakers have no TURN_ON");
  });
});

describe("player bar: transport through the api", () => {
  it("previous / play-pause / next / shuffle / repeat call the services of the player", async () => {
    const m = await bar();
    const { el } = m;
    assert.equal($(el, ".play").getAttribute("aria-label"), "Pausieren");
    assert.ok($(el, ".play").classList.contains("accent"), "the filled round main button");
    $(el, ".previous").click();
    $(el, ".play").click();
    $(el, ".next").click();
    $(el, ".shuffle").click();
    $(el, ".repeat").click();
    await flush(el);
    const calls = m.calls().filter((c) => c.domain === "media_player");
    assert.deepEqual(
      calls.map((c) => c.service),
      ["media_previous_track", "media_play_pause", "media_next_track", "shuffle_set", "repeat_set"],
    );
    for (const c of calls) assert.deepEqual(c.target, { entity_id: LIVING });
    assert.deepEqual(calls[3]!.data, { shuffle: true });
    assert.deepEqual(calls[4]!.data, { repeat: "one" }, "repeat cycles all → one");
  });

  it("checks at trigger time: a player that became unavailable is not called", async () => {
    const m = await bar();
    const { el } = m;
    const play = $(el, ".play");
    // hass changes for the API (current state) but the bar has not re-rendered yet.
    m.hass.states = withState(m.hass.states, LIVING, "unavailable");
    play.click();
    await flush(el);
    assert.equal(m.calls("media_player.media_play_pause").length, 0);
    assert.match(m.apiNotices.at(-1)!.text, /nicht verfügbar/);
  });

  it("seeks only on release (value-change), shows the drag value meanwhile", async () => {
    mock.timers.enable({ apis: ["setInterval", "Date"], now: T0 + 30_000 });
    const m = await bar();
    const { el } = m;
    assert.equal(text(el, ".time.elapsed"), "1:44");
    assert.equal(text(el, ".time.duration"), "3:34");
    const seek = slider(el, "seek");
    assert.equal(seek.max, 214);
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

  it("volume only on release; mute toggles with aria-pressed", async () => {
    const m = await bar();
    const { el } = m;
    const volume = slider(el, "volume-slider");
    assert.equal(volume.value, 35);
    fire(volume, "value-input", 60);
    await flush(el);
    assert.equal(m.calls("media_player.volume_set").length, 0);
    fire(volume, "value-change", 60);
    await flush(el);
    assert.deepEqual(m.calls("media_player.volume_set").map((c) => c.data), [{ volume_level: 0.6 }]);
    $(el, ".vol-inline .mute").click();
    await flush(el);
    assert.deepEqual(m.calls("media_player.volume_mute").map((c) => c.data), [{ is_volume_muted: true }]);
    await m.patch(LIVING, undefined, { is_volume_muted: true });
    assert.equal($(el, ".vol-inline .mute").getAttribute("aria-pressed"), "true");
    assert.equal($(el, ".vol-inline .mute ha-icon").getAttribute("icon"), "mdi:volume-off");
  });

  it("hides buttons without the feature (display only)", async () => {
    const m = await bar();
    await m.patch(LIVING, undefined, { supported_features: F.PLAY | F.PAUSE });
    const { el } = m;
    assert.ok(has(el, ".play"));
    for (const sel of [".previous", ".next", ".shuffle", ".repeat", ".mute", "massha-slider.volume-slider", ".vol-toggle", "massha-slider.seek"]) {
      assert.equal(has(el, sel), false, `${sel} hidden`);
    }
    assert.equal($(el, "[role=progressbar]").getAttribute("aria-valuemax"), "214", "without SEEK a plain bar");
    await m.patch(LIVING, undefined, { supported_features: F.NEXT_TRACK });
    assert.equal(has(el, ".play"), false);
    assert.ok(has(el, ".next"));
    // Shuffle/repeat also need the attribute (sources without it hide them).
    await m.patch(LIVING, undefined, { supported_features: ALL_FEATURES, shuffle: undefined, repeat: undefined });
    assert.equal(has(el, ".shuffle"), false);
    assert.equal(has(el, ".repeat"), false);
  });
});

describe("player bar: timer only while playing and visible", () => {
  it("ticks while playing; stops when paused, idle, disconnected or without duration", async () => {
    mock.timers.enable({ apis: ["setInterval", "Date"], now: T0 + 30_000 });
    const m = await bar();
    const { el } = m;
    assert.equal(el.ticking, true);
    mock.timers.tick(2000);
    await el.updateComplete;
    assert.equal(text(el, ".time.elapsed"), "1:46");
    await m.patch(LIVING, "paused", { media_position: 106, media_position_updated_at: new Date(T0 + 32_000).toISOString() });
    assert.equal(el.ticking, false, "paused");
    await m.patch(LIVING, "playing", { media_position_updated_at: new Date(T0 + 32_000).toISOString() });
    assert.equal(el.ticking, true);
    el.remove();
    assert.equal(el.ticking, false, "disconnected");
    document.body.append(el);
    await settle(el);
    assert.equal(el.ticking, true, "connected again");
    await m.patch(LIVING, "idle");
    assert.equal(el.ticking, false, "idle with the last medium: no seek bar, no timer");
    await m.patch(LIVING, "playing", { media_duration: undefined });
    assert.equal(el.ticking, false, "radio without duration");
  });

  it("stops while the document is hidden", async () => {
    mock.timers.enable({ apis: ["setInterval", "Date"], now: T0 });
    const { el } = await bar();
    assert.equal(el.ticking, true);
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    try {
      document.dispatchEvent(new Event("visibilitychange"));
      assert.equal(el.ticking, false);
    } finally {
      delete (document as unknown as Record<string, unknown>).visibilityState;
    }
    document.dispatchEvent(new Event("visibilitychange"));
    assert.equal(el.ticking, true);
  });

  it("stops while the bar is out of view (VisibilityTracker) and shows the current position again", async () => {
    mock.timers.enable({ apis: ["setInterval", "Date"], now: T0 + 30_000 });
    const io = fakeObserver();
    try {
      const { el } = await bar();
      assert.equal(el.ticking, true);
      io.set(false);
      assert.equal(el.ticking, false, "out of view");
      mock.timers.tick(10_000);
      io.set(true);
      assert.equal(el.ticking, true, "back in view");
      await el.updateComplete;
      assert.equal(text(el, ".time.elapsed"), "1:54", "jumps to the current position at once");
    } finally {
      io.restore();
    }
  });
});

describe("player bar: favorite", () => {
  it("presses the favorite button of the player and keeps the focus on the heart", async () => {
    const m = await bar();
    const { el } = m;
    const fav = $(el, ".fav");
    assert.equal(fav.getAttribute("aria-label"), "Zu Favoriten hinzufügen");
    fav.focus();
    fav.click();
    await flush(el);
    await settle(el);
    assert.deepEqual(m.calls("button.press").map((c) => c.target), [{ entity_id: "button.living_room_favorite_current_song" }]);
    assert.deepEqual(m.ctx.notices.at(-1), { text: "Zu Favoriten hinzugefügt", level: undefined });
    assertSame($(el, ".fav"), fav, "one element in both states");
    assert.equal(fav.getAttribute("aria-disabled"), "true");
    assert.equal(fav.getAttribute("aria-label"), "Bereits Favorit");
    assertSame(el.shadowRoot!.activeElement, fav, "focus stays");
  });

  it("already a favorite (shared queue answer): filled, disabled, no call", async () => {
    const living = structuredClone(queueFixture[LIVING]!) as RawQueue;
    living.current_item!.media_item!.favorite = true;
    const m = await bar({ responses: { "music_assistant.get_queue": queueResponder({ [LIVING]: living }) } });
    await flush(m.el);
    await settle(m.el);
    const fav = $(m.el, ".fav");
    assert.equal(fav.getAttribute("aria-label"), "Bereits Favorit");
    assert.equal($(m.el, ".fav ha-icon").getAttribute("icon"), "mdi:heart");
    fav.click();
    await flush(m.el);
    assert.equal(m.calls("button.press").length, 0);
  });

  it("no heart without favorite button or without a MA queue (external source)", async () => {
    const group = await bar({ playerId: "media_player.everywhere" });
    await group.patch("media_player.everywhere", "playing", { media_title: "Group Song", media_content_id: "x://1" });
    assert.ok(has(group.el, ".title"));
    assert.equal(has(group.el, ".fav"), false);
    const patio = await bar({ playerId: "media_player.patio" });
    assert.ok(has(patio.el, ".title"));
    assert.equal(has(patio.el, ".fav"), false);
  });
});

describe("player bar: speaker button", () => {
  it("the speaker button shows the speaker and fires massha-speakers from itself", async () => {
    const m = await bar();
    const { el } = m;
    const button = $(el, ".speaker");
    assert.equal(text(el, ".speaker .pname"), "Living Room");
    assert.equal(button.getAttribute("aria-label"), "Lautsprecher wählen, aktuell: Living Room");
    assert.equal(button.getAttribute("aria-haspopup"), "dialog");
    assert.equal(button.getAttribute("aria-expanded"), "false");
    const events: { detail: ToggleEventDetail; origin: EventTarget | undefined }[] = [];
    document.body.addEventListener(SPEAKERS_EVENT, (ev) => events.push({ detail: (ev as CustomEvent<ToggleEventDetail>).detail, origin: ev.composedPath()[0] }));
    button.click();
    assert.equal(events.length, 1);
    assert.deepEqual(events[0]!.detail, { open: true });
    assertSame(events[0]!.origin, button, "leaves from the button (focus can return there)");
    el.speakersOpen = true;
    await el.updateComplete;
    assert.equal(button.getAttribute("aria-expanded"), "true");
    button.click();
    assert.deepEqual(events[1]!.detail, { open: false });
  });

});

describe("player bar: volume pop-over of narrow bars", () => {
  it("opens with the slider focused, Esc closes it and returns the focus", async () => {
    const m = await bar();
    const { el } = m;
    const toggle = $(el, ".vol-toggle");
    assert.equal(toggle.getAttribute("aria-haspopup"), "dialog");
    assert.equal(toggle.getAttribute("aria-label"), "Lautstärke, 35 %");
    toggle.click();
    await settle(el);
    assert.equal(toggle.getAttribute("aria-expanded"), "true");
    const pop = $(el, ".vol-pop");
    assert.equal(pop.getAttribute("role"), "dialog");
    const popSlider = pop.querySelector("massha-slider")!;
    assert.ok(popSlider, "slider in the pop-over");
    assertSame(popSlider.shadowRoot!.activeElement, popSlider.shadowRoot!.querySelector(".slider"), "slider focused");
    fire(popSlider, "value-change", 70);
    await flush(el);
    assert.deepEqual(m.calls("media_player.volume_set").map((c) => c.data), [{ volume_level: 0.7 }]);
    pop.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, composed: true }));
    await settle(el);
    assert.equal(has(el, ".vol-pop"), false);
    assertSame(el.shadowRoot!.activeElement, $(el, ".vol-toggle"), "focus back on the icon");
  });

  it("a pointer outside closes it", async () => {
    const m = await bar();
    m.el.openVolume();
    await settle(m.el);
    assert.ok(has(m.el, ".vol-pop"));
    document.body.dispatchEvent(new Event("pointerdown", { bubbles: true, composed: true }));
    await settle(m.el);
    assert.equal(has(m.el, ".vol-pop"), false);
  });
});

describe("player bar: no work for irrelevant hass updates", () => {
  it("another player's update does not redraw the bar; the own player does", async () => {
    const m = await bar();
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
    el.hass = { ...other, states: withState(other.states, LIVING, "paused") };
    await settle(el);
    assert.equal(renders, 1, "own player changed: render");
    assert.equal($(el, ".play").getAttribute("aria-label"), "Abspielen");
  });
});


describe("player bar: mini variant (phone)", () => {
  async function mini(options: Parameters<typeof mount>[1] = {}): Promise<Mounted<Bar>> {
    const m = await bar(options);
    m.el.variant = "mini";
    await settle(m.el);
    return m;
  }

  it("cover, title and artist, play/pause, next and the speaker icon; nothing else", async () => {
    mock.timers.enable({ apis: ["setInterval", "Date"], now: T0 + 30_000 });
    const { el } = await mini();
    assert.equal(el.getAttribute("variant"), "mini");
    assert.ok(has(el, ".mini"));
    assert.equal(has(el, ".bar"), false);
    assert.equal($(el, ".mini").getAttribute("role"), "region");
    assert.equal($(el, ".mini").getAttribute("aria-label"), "Wiedergabe");
    assert.equal(text(el, ".title"), "Night Drive");
    assert.equal(text(el, ".sub"), "Demo Artist", "the artist only");
    for (const sel of [".play", ".next", "button.open massha-cover"]) assert.ok(has(el, sel), sel);
    for (const sel of [".previous", ".shuffle", ".repeat", ".fav", "massha-slider", ".vol-toggle", ".mute", ".time", ".queue"]) {
      assert.equal(has(el, sel), false, `${sel} not in the mini player`);
    }
    const speaker = $(el, ".speaker");
    assert.ok(speaker.classList.contains("icon-only"));
    assert.equal(has(el, ".speaker .pname"), false, "icon only");
    assert.equal(speaker.getAttribute("aria-label"), "Lautsprecher wählen, aktuell: Living Room", "the name is in the accessible name");
  });

  it("a thin progress line on top (display only), running with the tick", async () => {
    mock.timers.enable({ apis: ["setInterval", "Date"], now: T0 + 30_000 });
    const { el } = await mini();
    const line = $(el, ".line");
    assert.equal(line.getAttribute("aria-hidden"), "true");
    assert.equal(has(el, "[role=progressbar]"), false, "not a control");
    const width = () => Number.parseFloat(($(el, ".line-fill") as HTMLElement).style.width);
    assert.ok(Math.abs(width() - (104 / 214) * 100) < 0.01);
    assert.equal(el.ticking, true);
    mock.timers.tick(2000);
    await el.updateComplete;
    assert.ok(Math.abs(width() - (106 / 214) * 100) < 0.01);
  });

  it("controls through the api; a tap elsewhere opens the full-screen player", async () => {
    const m = await mini();
    const { el } = m;
    const events = fullscreenEvents();
    $(el, ".play").click();
    $(el, ".next").click();
    $(el, ".speaker").click();
    await flush(el);
    assert.deepEqual(
      m.calls().filter((c) => c.domain === "media_player").map((c) => c.service),
      ["media_play_pause", "media_next_track"],
    );
    assert.equal(events.length, 0, "buttons do not open it");
    $(el, ".mini").click();
    $(el, "button.open").click();
    assert.deepEqual(events.map((e) => e.detail), [{ open: true }, { open: true }]);
    assertSame(events[0]!.origin, $(el, "button.open"));
  });

  it("idle 'Ready · Artist' without a line; states as text; off with TURN_ON offers the power icon", async () => {
    const studio = await mini({ playerId: "media_player.studio" });
    assert.equal(text(studio.el, ".sub"), "Bereit · The Placeholders");
    assert.equal(has(studio.el, ".line"), false);
    assert.equal(studio.el.ticking, false);
    const kitchen = await mini({ playerId: "media_player.kitchen" });
    assert.equal(text(kitchen.el, ".title"), "Nichts läuft");
    assert.equal(has(kitchen.el, ".play"), false);
    const m = await mini();
    await m.patch(LIVING, "off", { supported_features: ALL_FEATURES | F.TURN_ON });
    const power = $(m.el, ".power-on");
    assert.ok(power.classList.contains("icon-btn"));
    assert.equal(power.getAttribute("aria-label"), "Einschalten");
    power.click();
    await flush(m.el);
    assert.equal(m.calls("media_player.turn_on").length, 1);
  });

  it("switching to mini closes an open volume pop-over", async () => {
    const m = await bar();
    m.el.openVolume();
    await settle(m.el);
    assert.ok(has(m.el, ".vol-pop"));
    m.el.variant = "mini";
    await settle(m.el);
    assert.equal(m.el._volumeOpen, false);
    assert.equal(has(m.el, ".vol-pop"), false);
  });
});
