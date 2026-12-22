// Interactive fixture preview. Parameters and named scenarios: docs/DEVELOPMENT.md.
import "./shims.js";
import { THEMES, applyTheme } from "./themes.js";
import { populateLanguages, previewLanguage } from "./languages.js";
import { createMockHass, loadFixtures } from "./mock-hass.js";
import { mediaAvailabilitySource } from "/dist/massha-card.js";

import { scenarios, scenarioParams } from "./scenarios.js";
import { settle as waitForPreview } from "./settle.js";

const TABS = ["discover", "search", "library", "favorites", "radio", "audiobooks", "folders", "now_playing"];

const params = scenarioParams(location.search);
if (params.has("gallery")) location.replace("./components.html?" + params);
const settle = (card, mock) => waitForPreview(card, mock, params.get("data") === "loading");
const rootFont = Number(params.get("root")) || 16;
document.documentElement.style.fontSize = `${rootFont}px`;

const state = {
  theme: params.get("theme") ?? "light",
  lang: previewLanguage(params.get("lang")),
  tab: params.get("tab") ?? "search",
  width: params.get("width") ?? "",
  layout: params.get("layout") ?? "",
  height: params.get("height") ?? "",
  shot: params.get("shot") === "1",
};
let extraConfig = {};
try {
  extraConfig = params.get("config") ? JSON.parse(params.get("config")) : {};
} catch (err) {
  console.error("preview: invalid config parameter", err);
}

const $ = (id) => document.getElementById(id);
const logList = $("log");

function updateUrl() {
  const p = new URLSearchParams(location.search);
  for (const [key, value] of Object.entries(state)) {
    if (key === "shot") continue;
    if (value) p.set(key, value);
    else p.delete(key);
  }
  history.replaceState(null, "", `${location.pathname}?${p}`);
}

function addLog(entry) {
  const li = document.createElement("li");
  const time = entry.time.toLocaleTimeString();
  li.textContent =
    entry.kind === "ws"
      ? `${time}  WS ${entry.type}\n${JSON.stringify(entry.data)}`
      : `${time}  ${entry.domain}.${entry.service}${entry.returnResponse ? " (response)" : ""}\n` +
        `target ${JSON.stringify(entry.target ?? {})}\ndata ${JSON.stringify(entry.data)}`;
  logList.prepend(li);
  console.info("[mock]", entry);
}

function setWidth(width) {
  document.documentElement.style.setProperty("--stage-width", width ? `${width}px` : state.shot ? "100%" : "760px");
}

/** height=: the stage gets this height and the card fills it like in a panel view. */
function setHeight(card, height) {
  const stage = $("stage");
  const rows = Number(params.get("rows")) || 0;
  const fixed = height || (rows > 0 ? `${rows * 64 - 8}px` : "");
  stage.classList.toggle("fixed-height", Boolean(fixed));
  document.documentElement.style.setProperty("--stage-height", fixed || "auto");
  card.layout = height ? "panel" : rows > 0 ? "grid" : undefined;
}

/* ------------------------------------------------------------------------------------------ */
/* Emulated dashboard views (view=sections|masonry|panel)                                       */
/* ------------------------------------------------------------------------------------------ */

const VIEW = ["sections", "masonry", "panel"].includes(params.get("view")) ? params.get("view") : "";

const conditionalClamp = (value, min, max) => {
  let v = value;
  if (typeof min === "number") v = Math.max(v, min);
  if (typeof max === "number") v = Math.min(v, max);
  return v;
};

/** Copy of the frontend's computeCardGridSize (20261028.8), defaults 12 columns, rows "auto". */
function computeCardGridSize(options) {
  const rows = options.rows ?? "auto";
  const columns = options.columns ?? 12;
  return {
    rows: typeof rows === "string" ? rows : conditionalClamp(rows, options.min_rows, options.max_rows),
    columns: typeof columns === "string" ? columns : conditionalClamp(columns, options.min_columns, options.max_columns),
  };
}

/** The card in an emulated view of Home Assistant; returns false without view=. */
function mountInView(card, config) {
  if (!VIEW) return false;
  const stage = $("stage");
  document.documentElement.style.setProperty("--header-height", "56px");
  document.body.classList.add("ha-view", `ha-${VIEW}`);
  const header = document.createElement("div");
  header.className = "ha-header";
  header.textContent = state.lang === "de" ? "Musik" : "Music";
  document.body.prepend(header);
  if (VIEW === "panel") {
    card.layout = "panel";
    stage.append(card);
    return true;
  }
  if (VIEW === "masonry") {
    const column = document.createElement("div");
    column.className = "ha-column";
    column.append(card);
    stage.append(column);
    return true;
  }
  // hui-grid-section: card.layout = "grid", then the merged and clamped grid options.
  const span = Math.min(4, Math.max(1, Number(params.get("span")) || 1));
  const section = document.createElement("div");
  section.className = "ha-section";
  section.style.setProperty("--column-span", String(span));
  const grid = document.createElement("div");
  grid.className = "ha-grid";
  const cell = document.createElement("div");
  cell.className = "ha-cell";
  card.layout = "grid";
  const { rows, columns } = computeCardGridSize({ ...card.getGridOptions(), ...(config.grid_options ?? {}) });
  if (typeof columns === "number") cell.style.setProperty("--column-size", String(columns));
  if (typeof rows === "number") cell.style.setProperty("--row-size", String(rows));
  cell.classList.toggle("fit-rows", typeof rows === "number");
  cell.classList.toggle("full-width", columns === "full");
  cell.append(card);
  grid.append(cell);
  section.append(grid);
  stage.append(section);
  window.masshaSection = { span, rows, columns, cell };
  return true;
}

/** rows=: grid_options of a section card with a fixed number of rows. */
function rowsConfig() {
  const rows = Number(params.get("rows")) || 0;
  return rows > 0 ? { grid_options: { rows } } : {};
}

function layoutConfig() {
  return state.layout ? { layout: state.layout } : {};
}

/** Invented extra search results: "Show all" in the groups and one LAN-only cover. */
function addMoreResults(fx) {
  const artist = fx.artists[0];
  const ref = { media_type: "artist", uri: artist.uri, name: artist.name, version: "", image: null, favorite: false, explicit: null };
  const albumImages = fx.albums.map((a) => a.image);
  ["Afterglow", "Small Hours", "Low Tide", "Paper Moon", "Static Bloom", "Late Bus"].forEach((name, i) => {
    const album = fx.albums[i % fx.albums.length];
    fx.tracks.push({
      media_type: "track",
      uri: `apple_music://track/39000${i}`,
      name,
      version: "",
      image: album.image,
      favorite: false,
      explicit: i === 2,
      artists: [ref],
      album: { media_type: "album", uri: album.uri, name: album.name, version: "", image: album.image },
    });
  });
  ["Glass Garden", "Slow Weather", "North Window"].forEach((name, i) => {
    fx.albums.push({ media_type: "album", uri: `apple_music://album/29000${i}`, name, version: "", image: albumImages[i % albumImages.length], favorite: false, explicit: false, artists: [ref] });
  });
  fx.playlists.push({ media_type: "playlist", uri: "apple_music--demo1234://playlist/pl.demo0099", name: "Demo Favorites", version: "", image: albumImages[1], favorite: true, explicit: false, owner: "Demo User" });
  // LAN-style Music Assistant image proxy URL: cannot load here, the cover keeps its icon.
  fx.podcasts.push({ media_type: "podcast", uri: "radio_demo://podcast/demo-hour", name: "The Demo Hour", version: "", image: "http://music-assistant.invalid:8095/imageproxy?path=demo-hour&provider=demo", favorite: false, explicit: false, publisher: "Demo Media" });
  fx.audiobooks.push({ media_type: "audiobook", uri: "library://audiobook/9", name: "The Demo Chronicles", version: "", image: albumImages[2], favorite: false, explicit: false, artists: [ref] });
}

/** cover=loading|lan: every cover shows its placeholder (as while loading, or blocked). */
function rewriteCovers(fx, mode) {
  const url = mode === "lan" ? "http://music-assistant.invalid:8095/imageproxy?path=demo" : "/dev/hold-image";
  const visit = (node) => {
    if (Array.isArray(node)) node.forEach(visit);
    else if (node && typeof node === "object") {
      for (const key of ["image", "entity_picture", "thumbnail"]) if (typeof node[key] === "string" && node[key]) node[key] = url;
      Object.values(node).forEach(visit);
    }
  };
  visit(fx);
}

async function applySearch(card, mock) {
  const search = params.get("search");
  const recent = (params.get("recent") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if ((!search && recent.length === 0) || state.tab !== "search") return;
  // The search element of the card's view pool.
  const tab = card.pool?.peek("search");
  if (!tab) {
    console.error("preview: the search tab is not shown (config tabs?)");
    return;
  }
  const input = tab.shadowRoot.querySelector("input");
  for (const term of recent) {
    // Enter keeps the term among the recent searches, like a user would.
    tab.setQuery(term);
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, composed: true, cancelable: true }));
    await settle(card, mock);
  }
  if (params.get("filter")) tab.setFilter(params.get("filter"));
  if (params.get("library") === "1") tab.setLibraryOnly(true);
  if (search) tab.setQuery(search, true);
  else tab.clear();
  input.blur();
  await settle(card, mock);
}

async function applyOpen(card, mock, fixtures) {
  const uri = params.get("open");
  if (!uri) return;
  const all = [...Object.values(fixtures.library).flatMap((page) => page.items), ...Object.values(fixtures.search).flat()];
  const raw = all.find((item) => item.uri === uri);
  if (!raw) {
    console.error(`preview: open=${uri} not found in the fixtures`);
    return;
  }
  const { normalizeItem } = await import("/src/api/normalize.ts");
  card.dispatchEvent(new CustomEvent("massha-open", { detail: { item: normalizeItem(raw) }, bubbles: true, composed: true }));
  await settle(card, mock);
}

/** folder=<name>/<name>: opens these levels of the folders view. */
async function applyFolder(card, mock) {
  for (const name of (params.get("folder") ?? "").split("/").filter(Boolean)) {
    const view = card.pool.peek("folders")?.shadowRoot;
    const rows = view?.querySelectorAll(`${view.querySelector(".detail") ? ".detail" : ".overview"} massha-media-row`) ?? [];
    const row = [...rows].find((r) => r.item.name === name);
    if (!row) {
      console.error(`preview: folder=${name} is not in the list`);
      return;
    }
    row.tap();
    await settle(card, mock);
  }
}

/** nav= and panel=: navigation entry, speaker panel or full-card player. */
async function applyPanel(card, mock) {
  const nav = params.get("nav");
  if (nav) {
    card.openTab(nav);
    await settle(card, mock);
  }
  const panel = params.get("panel");
  if (panel === "fullscreen" || panel === "fullscreen-queue" || panel === "speakers" || panel === "more") {
    await card.updateComplete;
    if (panel === "more") card.shadowRoot.querySelector("massha-panel-layout")?.openMore();
    else card.openTab(panel === "speakers" ? "speakers" : "now_playing");
    await settle(card, mock);
    if (panel === "fullscreen-queue") {
      const player = card.pool.peek("now_playing")?.shadowRoot;
      player?.querySelector(".queue-toggle")?.click();
      await settle(card, mock);
      if (params.get("queuePaging") === "1") {
        const queue = player?.querySelector("massha-queue")?.shadowRoot;
        queue?.querySelector('.earlier-toggle[aria-expanded="false"]')?.click();
        await settle(card, mock);
        const scroll = queue?.querySelector(".scroll");
        if (scroll) scroll.scrollTop = 0;
      }
    }
    // then=speakers: the speaker panel on top (e.g. above the full-card player).
    if (params.get("then") === "speakers") {
      card.openTab("speakers");
      await settle(card, mock);
    }
    // Opening moves the focus into the panel; screenshots show it without a focus ring.
    let active = document.activeElement;
    while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
    active?.blur?.();
  }
}

async function main() {
  for (const name of Object.keys(scenarios)) $("scenario").add(new Option(name, name));
  $("scenario").value = params.get("scenario") ?? "";
  $("scenario").onchange = () => {
    const name = $("scenario").value;
    const url = new URL(scenarios[name]?.gallery ? "./components.html" : "./preview.html", location.href);
    url.search = new URLSearchParams({ scenario: name, theme: state.theme, lang: state.lang });
    location.href = url.href;
  };
  if (state.shot) document.body.classList.add("shot");
  for (const [key, theme] of Object.entries(THEMES)) $("theme").add(new Option(theme.label, key));
  for (const tab of TABS) $("tab").add(new Option(tab, tab));
  $("theme").value = state.theme;
  populateLanguages($("lang"), state.lang);
  $("tab").value = state.tab;
  $("width").value = state.width;
  $("layout").value = state.layout;
  if (state.height && ![...$("height").options].some((o) => o.value === state.height)) $("height").add(new Option(state.height, state.height));
  $("height").value = state.height;
  const theme = applyTheme(state.theme);
  setWidth(state.width);

  const fixtures = await loadFixtures();
  const mode = params.get("data") ?? "fixtures";
  const catalog = mode === "fixtures" ? undefined : await (await import("./demo-catalog.js")).prepareCatalog(fixtures, mode, params, state.tab);
  // No selected speaker: simulate an installation without any player entities.
  if (params.get("player") === "none") {
    fixtures.states = {};
    fixtures.entities = {};
  }
  if (params.get("more") === "1") addMoreResults(fixtures.search);
  const coverMode = params.get("cover");
  if (coverMode === "loading" || coverMode === "lan") rewriteCovers(fixtures, coverMode);
  const media = params.get("media") ?? (mode !== "fixtures" && ["radio", "audiobooks"].includes(state.tab) ? state.tab : null);
  if (media !== null) {
    // Fixed answer instead of the probe of core/media-availability.ts.
    const kinds = media.split(",").map((s) => s.trim());
    const value = { radio: kinds.includes("radio"), audiobooks: kinds.includes("audiobooks") };
    mediaAvailabilitySource.get = async () => value;
    mediaAvailabilitySource.peek = () => value;
  }
  const card = document.createElement("massha-card");
  const mock = createMockHass(fixtures, {
    language: state.lang,
    darkMode: theme.darkMode,
    // queue=basic|full|jump: Home Assistant 2026.11 / with get_queue lists / with play_queue_item.
    queue: params.get("queue") ?? "basic",
    queuePaging: params.get("queuePaging") === "1",
    catalog,
    onLog: addLog,
    onChange: (hass) => {
      card.hass = hass;
    },
  });
  const startTab = TABS.includes(state.tab) ? state.tab : undefined;
  // Folders is opt-in: the preview only adds it to the navigation when it starts there.
  const tabs = startTab === "folders" ? { tabs: ["discover", "search", "library", "favorites", "folders"] } : {};
  const baseConfig = { type: "custom:massha-card", ...tabs, ...(startTab ? { default_tab: startTab } : {}), ...rowsConfig(), ...extraConfig };
  card.setConfig({ ...baseConfig, ...layoutConfig() });
  card.hass = mock.hass;
  if (!mountInView(card, { ...baseConfig, ...layoutConfig() })) {
    setHeight(card, state.height);
    $("stage").append(card);
  }

  $("theme").addEventListener("change", (ev) => {
    state.theme = ev.target.value;
    mock.setDarkMode(applyTheme(state.theme).darkMode);
    updateUrl();
  });
  $("lang").addEventListener("change", (ev) => {
    state.lang = previewLanguage(ev.target.value);
    mock.setLanguage(state.lang);
    updateUrl();
  });
  $("tab").addEventListener("change", (ev) => {
    state.tab = ev.target.value;
    card.openTab(state.tab);
    updateUrl();
  });
  $("width").addEventListener("change", (ev) => {
    state.width = ev.target.value;
    setWidth(state.width);
    updateUrl();
  });
  $("layout").addEventListener("change", (ev) => {
    state.layout = ev.target.value;
    card.setConfig({ ...baseConfig, ...layoutConfig() });
    updateUrl();
  });
  $("height").addEventListener("change", (ev) => {
    state.height = ev.target.value;
    setHeight(card, state.height);
    updateUrl();
  });
  $("reset").addEventListener("click", () => mock.reset());

  window.masshaPreview = { card, mock, fixtures };
  await settle(card, mock);
  if (params.get("player")) card.selectPlayer(params.get("player"));
  const join = (params.get("join") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (join.length > 1) {
    await mock.hass.callService("media_player", "join", { group_members: join.slice(1) }, { entity_id: join[0] });
  }
  await settle(card, mock);
  await applySearch(card, mock);
  await applyOpen(card, mock, fixtures);
  await applyFolder(card, mock);
  if (params.get("show") === "library") {
    card.openTab("library", { filter: { mediaType: params.get("filter") || "album", favorite: true } });
    await settle(card, mock);
  }
  if (params.get("query") && state.tab === "radio") {
    card.pool.peek("radio")?.setQuery(params.get("query"), true);
    await settle(card, mock);
  }
  await applyPanel(card, mock);
  const scroll = Number(params.get("scroll"));
  if (scroll > 0) {
    const layout = card.shadowRoot.querySelector("massha-panel-layout");
    const body = layout?.shadowRoot.querySelector(".content");
    const scroller = body?.firstElementChild?.shadowRoot?.querySelector(".scroll") ?? body;
    if (scroller) scroller.scrollTop = scroll;
    await settle(card, mock);
  }
  window.__masshaReady = true;
  document.dispatchEvent(new CustomEvent("massha-preview-ready"));
}

main().catch((err) => {
  console.error(err);
  window.__masshaError = String(err?.stack ?? err);
  const message = document.createElement("pre");
  message.textContent = window.__masshaError;
  document.body.prepend(message);
});
