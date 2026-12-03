// Gallery of the shared components (dev only). URL parameters:
//   theme=light|dark|mocha|latte  lang=<HA code>  shot=1  menu=1 (opens the play menu)  width=<px>

import "./shims.js";
import { THEMES, applyTheme } from "./themes.js";
import { populateLanguages, previewLanguage } from "./languages.js";
import { createMockHass, loadFixtures } from "./mock-hass.js";
import "/dist/massha-card.js";
// Pure src modules without bare imports are served transpiled by dev/server.mjs.
import { normalizeItem } from "/src/api/normalize.ts";

import { scenarioParams } from "./scenarios.js";
import { settle } from "./settle.js";
import { prepareGallery, showBars, showQueue } from "./panel-gallery.js";

const params = scenarioParams(location.search);
const gallery = params.get("gallery") ?? "components";
const themeName = params.get("theme") ?? "light";
const lang = previewLanguage(params.get("lang"));
if (params.get("shot") === "1") document.body.classList.add("shot");
if (params.get("width")) document.documentElement.style.setProperty("--stage-width", `${params.get("width")}px`);

const $ = (id) => document.getElementById(id);

function formatTime(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

async function main() {
  for (const [key, theme] of Object.entries(THEMES)) $("theme").add(new Option(theme.label, key));
  $("theme").value = themeName;
  populateLanguages($("lang"), lang);
  const theme = applyTheme(themeName);
  const fixtures = await loadFixtures();

  prepareGallery(fixtures, params);
  const subscribers = [];
  // A detached card provides the API instance (same code path as in the real card).
  const card = document.createElement("massha-card");
  card.setConfig({ type: "custom:massha-card" });
  const mock = createMockHass(fixtures, {
    language: lang,
    darkMode: theme.darkMode,
    queue: params.get("queue") ?? "basic",
    onLog: (entry) => console.info("[mock]", entry),
    onChange: (hass) => {
      card.hass = hass;
      for (const row of document.querySelectorAll("massha-media-row")) row.hass = hass;
      $("menu").hass = hass;
      for (const element of subscribers) element.hass = hass;
    },
  });
  card.hass = mock.hass;

  const hint = $("hint");
  const ctx = { selectPlayer() {}, openTab() {}, notify: (text, level) => hint.show(text, level) };
  const menu = $("menu");
  Object.assign(menu, { hass: mock.hass, api: card.api, playerId: "media_player.living_room", ctx });

  $("theme").addEventListener("change", (ev) => mock.setDarkMode(applyTheme(ev.target.value).darkMode));
  $("lang").addEventListener("change", (ev) => mock.setLanguage(previewLanguage(ev.target.value)));
  if (gallery !== "components") {
    document.body.classList.add("panel-gallery");
    const stage = $("gallery");
    stage.append(hint);
    const props = { hass: mock.hass, api: card.api, ctx, config: card._config };
    const register = (tag, extra) => {
      const element = Object.assign(document.createElement(tag), props, extra);
      subscribers.push(element);
      return element;
    };
    if (gallery === "bars") await showBars({ stage, register, params, mock });
    else if (gallery === "queue") await showQueue({ stage, register, params, mock, fixtures });
    else throw new Error("Unknown gallery: " + gallery);
    await settle(stage, mock);
    window.__masshaReady = true;
    return;
  }

  const s = fixtures.search;
  const items = [s.tracks[0], s.tracks[1], s.tracks[3], s.albums[2], s.artists[0], s.artists[3], s.playlists[0], s.radio[1], s.podcasts[0]].map(normalizeItem);
  const rows = $("rows");
  items.forEach((item, i) => {
    const row = document.createElement("massha-media-row");
    row.item = item;
    row.hass = mock.hass;
    if (i === 0) row.active = true;
    if (item.mediaType === "radio") row.disabled = true;
    rows.append(row);
  });

  const cardEl = $("card");
  cardEl.addEventListener("massha-menu", (ev) => {
    menu.item = ev.detail.item;
  });
  cardEl.addEventListener("massha-menu-close", () => {
    menu.item = undefined;
  });
  cardEl.addEventListener("massha-play", (ev) => {
    void card.api.playMedia("media_player.living_room", ev.detail.item, ev.detail.options);
    hint.show(`play_media: ${ev.detail.item.name}`, "info");
  });
  cardEl.addEventListener("massha-open", (ev) => hint.show(`open: ${ev.detail.item.name}`, "info"));

  $("progress").formatValue = formatTime;
  $("volume").formatValue = (v) => `${v} %`;
  for (const id of ["progress", "volume"]) {
    $(id).addEventListener("value-change", (ev) => hint.show(`${id}: ${ev.detail.value}`, "info"));
  }
  $("hint-info").addEventListener("click", () => hint.show("Added: Night Drive", "info"));
  $("hint-warning").addEventListener("click", () => hint.show("Bedroom is unavailable", "warning"));
  $("hint-error").addEventListener("click", () => hint.show("Failed: Player busy", "error"));

  if (params.get("menu") === "1") menu.item = items[1];
  if (params.get("hint")) hint.show(params.get("hint"), params.get("level") ?? "warning", 60_000);

  for (let i = 0; i < 3; i++) await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  window.__masshaReady = true;
}

main().catch((err) => {
  console.error(err);
  window.__masshaError = String(err?.stack ?? err);
});
