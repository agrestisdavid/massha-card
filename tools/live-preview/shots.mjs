#!/usr/bin/env node
// Optional live evaluation; all artifacts contain private HA data and stay outside the repository.
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { openPage, withBrowser } from "../browser/session.mjs";
import { privateOutputDirectory, writePrivateFile } from "../lib/private-output.mjs";
import { UsageError } from "../lib/args.mjs";
import { createScrubber } from "../lib/redact.mjs";
import { PRIVATE_DIR, resolveHaUrl, startLivePreview } from "./server.mjs";
import { compareShapes, formatComparison, shapeOfAll } from "./shape.mjs";

const ROOT = resolve(fileURLToPath(new URL("../..", import.meta.url)));
// foreign: a player fed by another source (active_queue null); empty: an available player
// without media; blocked: a deliberate click on play/pause (must be refused by the bridge).
const ALL_VIEWS = ["now_playing", "search", "library", "album", "speakers", "foreign", "empty", "blocked"];
const VIEW_TAB = { now_playing: "now_playing", search: "search", library: "library", album: "library", foreign: "now_playing", empty: "now_playing", blocked: "now_playing" };
const LIBRARY_TYPES = ["track", "album", "artist", "playlist", "radio", "podcast", "audiobook"];

const defaults = { sizes: "390x844,1280x800", themes: "", views: ALL_VIEWS.join(","), lang: "", out: "", "ha-url": "", config: undefined, chrome: process.env.CHROME_PATH };
const HELP = `Usage: npm run live:shots -- [options]
  --sizes <WxH,...>     viewport sizes (default 390x844,1280x800)
  --themes <spec,...>   HA theme names with :light or :dark (or ha:light,ha:dark)
  --views <names>       ${ALL_VIEWS.join(",")}
  --lang <de|en>        card language (default: HA language)
  --out <dir>           private output directory, outside the repository
  --ha-url <url>        HA URL (see live --help); token only from HOMEASSISTANT_TOKEN
  --config <file>       deploy config for haUrl (see live --help); none skips it
  --chrome <path>       executable (or CHROME_PATH)
  -h, --help            show this help`;

/** Queries can contain short-lived image tokens; keep only the path in diagnostics. */
const bareUrl = url => String(url).split("?")[0];

/** A bounded basename, unique even when different theme names normalize to the same slug. */
export function screenshotName(view, theme, size, scrub) {
  const part = value => scrub(value).replace(/[^a-z0-9_-]+/gi, "_").slice(0, 40);
  const suffix = createHash("sha256").update(scrub(theme)).digest("hex").slice(0, 8);
  return `live-${part(view)}-${part(theme)}-${suffix}-${part(size)}`;
}

async function livePage(cdp, url, viewport) {
  const events = { console: [], exceptions: [], failed: [], httpErrors: [] };
  const requests = new Map();
  const onEvent = (msg) => {
    const p = msg.params;
    if (msg.method === "Runtime.consoleAPICalled" && ["error", "warning", "warn"].includes(p.type)) {
      events.console.push({ type: p.type, text: p.args.map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 500) });
    } else if (msg.method === "Runtime.exceptionThrown") {
      events.exceptions.push(String(p.exceptionDetails.exception?.description ?? p.exceptionDetails.text).slice(0, 500));
    } else if (msg.method === "Network.requestWillBeSent") {
      requests.set(p.requestId, p.request.url);
    } else if (msg.method === "Network.responseReceived" && p.response.status >= 400) {
      events.httpErrors.push({ status: p.response.status, url: bareUrl(p.response.url) });
    } else if (msg.method === "Network.loadingFailed" && !p.canceled) {
      events.failed.push({ error: p.errorText, blocked: p.blockedReason ?? null, url: bareUrl(requests.get(p.requestId) ?? "?") });
    } else if (msg.method === "Log.entryAdded" && ["error", "warning"].includes(p.entry.level)) {
      events.console.push({ type: `log-${p.entry.level}`, text: `${p.entry.text} ${bareUrl(p.entry.url ?? "")}`.slice(0, 500) });
    }
  };
  const page = await openPage(cdp, url, { ...viewport, onEvent, timeout: 30_000 });
  return { ...page, events };
}

/* ------------------------------------------------------------------ */
/* In-page functions (serialized with toString, run in the browser)   */
/* ------------------------------------------------------------------ */

/** Waits until no bridge call is in flight for 400 ms, then for rendering and images. */
async function pageSettle(maxMs) {
  const start = Date.now();
  let quietSince = 0;
  while (Date.now() - start < maxMs) {
    if ((window.__masshaLivePending ?? 0) === 0) {
      quietSince ||= Date.now();
      if (Date.now() - quietSince > 400) break;
    } else quietSince = 0;
    await new Promise((r) => setTimeout(r, 50));
  }
  await window.masshaLive.waitForStable(5000);
  await new Promise((r) => setTimeout(r, 200));
}

/** Facts about the players, registry lookups and every read the card uses (timed). */
async function pageProbe(libraryTypes) {
  const { card } = window.masshaLive;
  const hass = card.hass;
  const api = card.api;
  const { states, entities, devices } = hass;
  const imageKind = (url) => {
    if (!url) return "none";
    if (url.startsWith("data:")) return "data";
    if (url.startsWith("/")) return url.startsWith("/api/media_player_proxy/") ? "relative-ha-proxy" : "relative-other";
    if (/^https:\/\/[^/]*mzstatic\.com\//.test(url)) return /\/(\d+|\{w\})x(\d+|\{h\})[A-Za-z0-9.-]*\.(jpe?g|png|webp)/i.test(url) ? "apple-sized" : "apple-other";
    if (url.startsWith("https:")) return "https-other";
    if (url.startsWith("http:")) return /imageproxy/.test(url) ? "http-ma-imageproxy" : "http-other";
    return "other";
  };
  const kinds = {};
  const countKind = (scope, url) => {
    const kind = imageKind(url);
    kinds[scope] ??= {};
    kinds[scope][kind] = (kinds[scope][kind] ?? 0) + 1;
  };
  const timed = async (label, fn) => {
    const t0 = performance.now();
    try {
      const value = await fn();
      return { label, ok: true, ms: Math.round(performance.now() - t0), value };
    } catch (err) {
      return { label, ok: false, ms: Math.round(performance.now() - t0), error: { code: err?.code ?? null, message: String(err?.message ?? err) } };
    }
  };

  const maEntities = Object.values(entities).filter((e) => e.platform === "music_assistant");
  const players = card.players();
  const expectedEntries = [...new Set(maEntities.map((e) => devices[e.device_id]?.primary_config_entry).filter(Boolean))];
  const playerInfo = players.map((id) => {
    const s = states[id];
    const a = s?.attributes ?? {};
    const entry = entities[id];
    const device = entry?.device_id ? devices[entry.device_id] : undefined;
    const buttons = maEntities.filter((b) => b.entity_id.startsWith("button.") && b.device_id && b.device_id === entry?.device_id);
    const fav = buttons.find((b) => b.translation_key === "favorite_now_playing");
    return {
      id,
      name: a.friendly_name ?? null,
      state: s?.state ?? "missing",
      mass_player_type: a.mass_player_type ?? null,
      device_class: a.device_class ?? null,
      supported_features: a.supported_features ?? null,
      group_members: a.group_members ?? null,
      active_queue: a.active_queue === undefined ? "undefined" : a.active_queue === null ? "null" : "set",
      app_id: a.app_id ?? null,
      source: a.source ?? null,
      has_title: Boolean(a.media_title),
      picture: imageKind(a.entity_picture),
      picture_local: imageKind(a.entity_picture_local ?? undefined),
      hidden: entry?.hidden ?? false,
      device_config_entries: device?.config_entries?.length ?? 0,
      device_primary_is_expected: device ? expectedEntries.includes(device.primary_config_entry) : false,
      favorite_button: fav?.entity_id ?? null,
      favorite_state: fav ? (states[fav.entity_id]?.state ?? "missing") : null,
      ma_buttons_on_device: buttons.map((b) => b.translation_key ?? null),
    };
  });
  // Entities of MA that are not offered (hidden, tv, …) for the report.
  const notOffered = maEntities
    .filter((e) => e.entity_id.startsWith("media_player.") && !players.includes(e.entity_id))
    .map((e) => ({ id: e.entity_id, hidden: e.hidden ?? false, device_class: states[e.entity_id]?.attributes.device_class ?? null, state: states[e.entity_id]?.state ?? "missing" }));

  const calls = [];
  const library = {};
  for (const type of libraryTypes) {
    const r = await timed(`get_library ${type}`, () => api.getLibrary({ mediaType: type, limit: 25 }));
    calls.push({ label: r.label, ok: r.ok, ms: r.ms, error: r.error });
    if (r.ok) {
      library[type] = { count: r.value.items.length, hasMore: r.value.hasMore, orderBy: r.value.orderBy, items: r.value.items };
      for (const item of r.value.items) countKind(`library ${type}`, item.image);
    }
  }
  // Paging, favorites filter, sort order and the artist search of the detail view.
  const extra = {};
  const extraCalls = [
    ["get_library track offset 25", () => api.getLibrary({ mediaType: "track", limit: 25, offset: 25 })],
    ["get_library track favorite", () => api.getLibrary({ mediaType: "track", limit: 25, favorite: true })],
    ["get_library album last_played_desc", () => api.getLibrary({ mediaType: "album", limit: 25, orderBy: "last_played_desc" })],
  ];
  for (const [label, fn] of extraCalls) {
    const r = await timed(label, fn);
    calls.push({ label: r.label, ok: r.ok, ms: r.ms, error: r.error });
    extra[label] = r.ok ? { count: r.value.items.length, offset: r.value.offset, orderBy: r.value.orderBy } : { error: r.error };
  }
  const firstPage = new Set((library.track?.items ?? []).map((i) => i.uri));
  const offsetPage = await api.getLibrary({ mediaType: "track", limit: 25, offset: 25 }).catch(() => undefined);
  extra.pagingDistinct = offsetPage ? offsetPage.items.every((i) => !firstPage.has(i.uri)) : null;
  const artistName = library.artist?.items[0]?.raw?.name;
  if (artistName) {
    const r = await timed("search artist param", () => api.search({ query: artistName, mediaTypes: ["track", "album"], artist: artistName, limit: 10 }));
    calls.push({ label: r.label, ok: r.ok, ms: r.ms, error: r.error });
    extra["search artist param"] = r.ok ? { tracks: r.value.tracks.length, albums: r.value.albums.length, other: r.value.artists.length + r.value.playlists.length } : { error: r.error };
  }
  const album = library.album?.items.find((i) => typeof i.raw?.name === "string" && i.raw.name.trim().length >= 3);
  const query = album ? album.raw.name.trim() : (library.track?.items[0]?.raw?.name ?? "a");
  const search = await timed("search all", () => api.search({ query, limit: 5 }));
  calls.push({ label: search.label, ok: search.ok, ms: search.ms, error: search.error });
  const searchCounts = {};
  let queryHit = false;
  if (search.ok) {
    for (const [category, items] of Object.entries(search.value)) {
      searchCounts[category] = items.length;
      for (const item of items) countKind(`search ${category}`, item.image);
    }
    queryHit = search.value.albums.some((i) => i.raw?.name === album?.raw?.name);
  }
  const libraryOnly = await timed("search library_only", () => api.search({ query, limit: 5, libraryOnly: true }));
  calls.push({ label: libraryOnly.label, ok: libraryOnly.ok, ms: libraryOnly.ms, error: libraryOnly.error });

  const player = card.playerId;
  const browse = {};
  const browseTargets = [
    ["album", album],
    ["playlist", library.playlist?.items[0]],
    ["artist", library.artist?.items[0]],
  ];
  for (const [type, item] of browseTargets) {
    if (!item || !player) continue;
    const r = await timed(`browse ${type}`, () => api.browse(player, item.uri, type));
    calls.push({ label: r.label, ok: r.ok, ms: r.ms, error: r.error });
    if (r.ok) {
      browse[type] = {
        uri_scheme: item.uri.split("://")[0],
        children: r.value.children.length,
        notShown: r.value.notShown,
        canPlay: r.value.canPlay,
        childTypes: [...new Set(r.value.children.map((c) => c.mediaType))],
        childSubtitles: r.value.children.filter((c) => c.subtitle).length,
        image: r.value.image ? imageKind(r.value.image) : "none",
      };
      for (const child of r.value.children) countKind(`browse ${type}`, child.image);
    } else browse[type] = { error: r.error };
  }
  const queues = {};
  for (const info of playerInfo) {
    if (info.active_queue !== "set" || ["unavailable", "unknown", "missing"].includes(info.state)) continue;
    const r = await timed(`get_queue ${info.id}`, () => api.getQueue(info.id));
    calls.push({ label: "get_queue", ok: r.ok, ms: r.ms, error: r.error });
    queues[info.id] = r.ok
      ? {
          found: Boolean(r.value),
          active: r.value?.active ?? null,
          itemCount: r.value?.itemCount ?? null,
          hasCurrent: Boolean(r.value?.current),
          hasNext: Boolean(r.value?.next),
          currentImage: imageKind(r.value?.current?.media?.image),
          nameHasDash: Boolean(r.value?.current?.name?.includes(" - ")),
        }
      : { error: r.error };
  }
  return {
    selectedPlayer: player ?? null,
    resolvedEntry: api.host.configEntryId() ?? null,
    expectedEntries,
    players: playerInfo,
    notOffered,
    calls,
    query,
    queryHit,
    album: album ?? null,
    library: Object.fromEntries(Object.entries(library).map(([k, v]) => [k, { count: v.count, hasMore: v.hasMore, orderBy: v.orderBy }])),
    searchCounts,
    browse,
    queues,
    imageKinds: kinds,
    extra,
  };
}

/** Drives one view and describes what is on screen. */
async function pageView(view, ctx) {
  const { card } = window.masshaLive;
  const root = card.shadowRoot;
  // Overlays and content views share a view pool.
  const poolKey = { search: "search", library: "library", album: "library", speakers: "speakers" }[view] ?? "now_playing";
  await pageSettle(15000);
  let action = null;
  if (poolKey === "now_playing") card.openTab("now_playing");
  await pageSettle(15000);
  if (view === "search") {
    const tab = card.pool.peek("search");
    tab.setQuery(ctx.query, true);
    action = "search";
  } else if (view === "album" && ctx.album) {
    card.openTab("library", { open: { uri: ctx.album.uri, mediaType: "album", name: ctx.album.name, item: ctx.album } });
    action = "open album";
  } else if (view === "blocked") {
    const tab = card.pool.peek("now_playing");
    const button = tab?.shadowRoot?.querySelector("button.play");
    if (button) {
      button.click();
      action = "click play/pause";
    }
  }
  await pageSettle(20000);
  if (view === "blocked") await new Promise((r) => setTimeout(r, 300));

  // Deep walk through all shadow roots.
  const all = [];
  const walk = (node) => {
    for (const el of node.querySelectorAll("*")) {
      all.push(el);
      if (el.shadowRoot) walk(el.shadowRoot);
    }
  };
  walk(root);
  const texts = [];
  const collectText = (node) => {
    for (const child of node.childNodes) {
      if (child.nodeType === 3) {
        const t = child.textContent.trim();
        if (t) texts.push(t);
      } else if (child.nodeType === 1) {
        if (["STYLE", "SCRIPT"].includes(child.tagName)) continue;
        if (child.shadowRoot) collectText(child.shadowRoot);
        collectText(child);
      }
    }
  };
  const tab = card.pool.peek(poolKey);
  if (tab?.shadowRoot) collectText(tab.shadowRoot);
  const headerTexts = [];
  // Include the player bar (mini player on phones) in the evaluation.
  const header = root.querySelector("massha-panel-layout")?.shadowRoot?.querySelector("massha-player-bar");
  if (header?.shadowRoot) {
    const before = texts.length;
    collectText(header.shadowRoot);
    headerTexts.push(...texts.splice(before));
  }
  const imgs = all.filter((el) => el.tagName === "IMG");
  const covers = all.filter((el) => el.tagName === "MASSHA-COVER");
  const hint = root.querySelector("massha-hint");
  const hintText = hint?.shadowRoot ? [...hint.shadowRoot.querySelectorAll("*")].map((e) => (e.children.length === 0 ? e.textContent.trim() : "")).filter(Boolean).join(" ") : "";
  const card0 = root.querySelector("ha-card");
  return {
    action,
    ...window.masshaLive.position(),
    player: card.playerId ?? null,
    rows: all.filter((el) => el.tagName === "MASSHA-MEDIA-ROW").length,
    images: {
      total: imgs.length,
      loaded: imgs.filter((i) => i.complete && i.naturalWidth > 0).length,
      broken: imgs.filter((i) => i.complete && i.naturalWidth === 0).length,
      pending: imgs.filter((i) => !i.complete).length,
    },
    coverPlaceholders: covers.filter((c) => c.shadowRoot?.querySelector(".placeholder")).length,
    covers: covers.length,
    hint: hintText,
    headerText: headerTexts.join(" | ").slice(0, 300),
    text: texts.join(" | ").slice(0, 900),
    cardHeight: Math.round(card0?.getBoundingClientRect().height ?? 0),
    scrollOverflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
  };
}

/* ------------------------------------------------------------------ */
/* Evaluation                                                          */
/* ------------------------------------------------------------------ */

function fixture(path) {
  return JSON.parse(readFileSync(join(ROOT, "test", "fixtures", path), "utf8"));
}

function stats(values) {
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 0) return { n: 0 };
  return { n: sorted.length, min: sorted[0], median: sorted[Math.floor(sorted.length / 2)], max: sorted.at(-1) };
}

/** Field differences between the live answers seen by the bridge and the fixtures. */
function formatDiffs(bridge) {
  const raw = (label) => (bridge.raw.get(label) ?? []).filter((r) => r.response !== undefined && r.response !== null);
  const sections = [];
  const add = (title, liveSamples, fixtureSamples) => {
    if (liveSamples.length === 0) {
      sections.push({ title, diff: null, text: `### ${title}\n\nNo live response collected.` });
      return;
    }
    const diff = compareShapes(shapeOfAll(liveSamples), shapeOfAll(fixtureSamples));
    sections.push({ title, diff, text: formatComparison(title, diff) });
  };
  add("music_assistant.search → ma/search.json", raw("music_assistant.search").map((r) => r.response), [fixture("ma/search.json")]);
  for (const type of LIBRARY_TYPES) {
    add(
      `music_assistant.get_library (${type}) → ma/library-${type}.json`,
      raw("music_assistant.get_library").filter((r) => r.request?.data?.media_type === type).map((r) => r.response),
      [fixture(`ma/library-${type}.json`)],
    );
  }
  add(
    "music_assistant.get_queue (per player) → ma/queue.json",
    raw("music_assistant.get_queue").flatMap((r) => Object.values(r.response)),
    Object.values(fixture("ma/queue.json")),
  );
  for (const type of ["album", "playlist", "artist"]) {
    add(
      `WS media_player/browse_media (${type}) → ma/browse-${type}.json`,
      raw("WS media_player/browse_media").filter((r) => String(r.request?.media_content_id ?? "").includes(`://${type}/`)).map((r) => r.response),
      [fixture(`ma/browse-${type}.json`)],
    );
  }
  const fxStates = Object.values(fixture("hass/states.json"));
  const fxEntities = Object.values(fixture("hass/entities.json"));
  const fxDevices = Object.values(fixture("hass/devices.json"));
  const maEntities = Object.values(bridge.entities).filter((e) => e.platform === "music_assistant");
  const maIds = new Set(maEntities.map((e) => e.entity_id));
  const maDeviceIds = new Set(maEntities.map((e) => e.device_id).filter(Boolean));
  const liveStates = Object.values(bridge.states).filter((s) => maIds.has(s.entity_id));
  add(
    "hass.states (available MA players) → hass/states.json",
    liveStates.filter((s) => s.entity_id.startsWith("media_player.") && s.state !== "unavailable"),
    fxStates.filter((s) => s.entity_id.startsWith("media_player.") && s.attributes.mass_player_type !== undefined && s.state !== "unavailable"),
  );
  add(
    "hass.states (MA favorite buttons) → hass/states.json",
    liveStates.filter((s) => s.entity_id.startsWith("button.")),
    fxStates.filter((s) => s.entity_id.startsWith("button.")),
  );
  add(
    "hass.entities (music_assistant platform) → hass/entities.json",
    maEntities,
    fxEntities.filter((e) => e.platform === "music_assistant"),
  );
  add(
    "hass.devices (devices of MA entities) → hass/devices.json",
    Object.values(bridge.devices).filter((d) => maDeviceIds.has(d.id)),
    fxDevices,
  );
  return sections;
}

function timingTable(log) {
  const groups = new Map();
  for (const e of log) {
    if (e.kind === "proxy" || e.allowed === false || typeof e.ms !== "number") continue;
    const label = e.label === "music_assistant.get_library" ? `${e.label} (${e.request?.data?.media_type ?? "?"})` : e.label;
    const g = groups.get(label) ?? { ok: [], failed: 0 };
    if (e.ok) g.ok.push(e.ms);
    else g.failed += 1;
    groups.set(label, g);
  }
  const lines = ["| Request | n ok | Errors | min | Median | max |", "|---|---|---|---|---|---|"];
  for (const [label, g] of [...groups].sort()) {
    const s = stats(g.ok);
    lines.push(`| ${label} | ${s.n} | ${g.failed} | ${s.min ?? "–"} | ${s.median ?? "–"} | ${s.max ?? "–"} ms |`);
  }
  const proxy = log.filter((e) => e.kind === "proxy");
  const pOk = proxy.filter((e) => e.ok).map((e) => e.ms);
  const ps = stats(pOk);
  lines.push(`| Image proxy (relative HA URLs) | ${ps.n} | ${proxy.length - pOk.length} | ${ps.min ?? "–"} | ${ps.median ?? "–"} | ${ps.max ?? "–"} ms |`);
  return lines.join("\n");
}

function reportMarkdown({ meta, probe, shots, diffs, bridge }) {
  const L = [];
  L.push(`# massha-card read-only live evaluation (private)`, "");
  L.push(`- Time: ${meta.time}`, `- HA ${meta.haVersion}, language ${meta.language}, Themes ${meta.themes.join(", ")}`, `- Sizes ${meta.sizes.join(", ")}`, `- Bundle ${meta.bundleBytes} B`, "");
  L.push("## config_entry_id", "");
  const entryOk = probe.expectedEntries.length === 1 && probe.resolvedEntry === probe.expectedEntries[0];
  L.push(`- resolved: \`${probe.resolvedEntry}\``, `- expected (primary_config_entry of MA devices): ${probe.expectedEntries.map((e) => `\`${e}\``).join(", ")}`, `- Result: ${entryOk ? "match" : "MISMATCH"}`, "");
  L.push("## Player", "", "| Player | State | Type | Group | Queue | app_id | Title | Image | Favorite button | Button state |", "|---|---|---|---|---|---|---|---|---|---|");
  for (const p of probe.players) {
    L.push(`| ${p.id} (${p.name ?? "–"}) | ${p.state} | ${p.mass_player_type ?? "–"} | ${Array.isArray(p.group_members) ? p.group_members.length : "–"} | ${p.active_queue} | ${p.app_id ?? "–"} | ${p.has_title ? "yes" : "no"} | ${p.picture} | ${p.favorite_button ?? "MISSING"} | ${p.favorite_state ?? "–"} |`);
  }
  if (probe.notOffered.length) {
    L.push("", "Not offered (MA platform):", ...probe.notOffered.map((p) => `- ${p.id}: hidden=${p.hidden}, device_class=${p.device_class}, state=${p.state}`));
  }
  L.push("", `Selected player: ${probe.selectedPlayer}`, "");
  L.push("## Requests (through card.api)", "", "| Request | ok | ms | Errors |", "|---|---|---|---|");
  for (const c of probe.calls) L.push(`| ${c.label} | ${c.ok ? "yes" : "no"} | ${c.ms} | ${c.error ? `${c.error.code}: ${c.error.message}` : ""} |`);
  L.push("", `Search term (from library): „${probe.query}“, album in results: ${probe.queryHit ? "yes" : "no"}`);
  L.push("", "Library: " + Object.entries(probe.library).map(([k, v]) => `${k} ${v.count}${v.hasMore ? "+" : ""} (order ${v.orderBy || "–"})`).join(", "));
  L.push("", "Other reads: " + JSON.stringify(probe.extra));
  L.push("", "Search: " + Object.entries(probe.searchCounts).map(([k, v]) => `${k} ${v}`).join(", "));
  L.push("", "Browse:", ...Object.entries(probe.browse).map(([k, v]) => `- ${k}: ${JSON.stringify(v)}`));
  L.push("", "Queues:", ...Object.entries(probe.queues).map(([k, v]) => `- ${k}: ${JSON.stringify(v)}`));
  L.push("", "Image URL types:", ...Object.entries(probe.imageKinds).map(([k, v]) => `- ${k}: ${JSON.stringify(v)}`), "");
  L.push("## Bridge call timings", "", timingTable(bridge.log), "");
  L.push("## Views", "");
  for (const s of shots) {
    L.push(`### ${s.scenario} · ${s.theme} · ${s.size}`, "", `- File: ${s.file}`, `- ready after ${s.readyMs} ms, action: ${s.info?.action ?? "–"}, navigation ${s.info?.navigationView ?? "–"}, overlay ${s.info?.overlay ?? "none"}, player ${s.info?.player}`);
    if (s.error) L.push(`- ERROR: ${s.error}`);
    if (s.info) {
      L.push(`- Rows ${s.info.rows}, Cover ${s.info.covers} (placeholders ${s.info.coverPlaceholders}), images ${s.info.images.loaded}/${s.info.images.total} loaded, ${s.info.images.broken} broken, ${s.info.images.pending} pending`);
      L.push(`- Card height ${s.info.cardHeight} px, horizontal overflow: ${s.info.scrollOverflowX ? "yes" : "no"}`);
      if (s.info.hint) L.push(`- Hint: „${s.info.hint}“`);
      L.push(`- Player bar: ${s.info.headerText}`, `- Content: ${s.info.text}`);
    }
    L.push(`- Bridge calls: ${s.calls.map((c) => `${c.label}${c.allowed === false ? " BLOCKED" : c.ok ? ` ${c.ms} ms` : ` Errors ${c.error?.code ?? c.status ?? ""}`}`).join(", ") || "none"}`);
    const proxyFailed = s.proxy.filter((p) => !p.ok);
    L.push(`- Image proxy: ${s.proxy.length} requests, ${proxyFailed.length} failed${proxyFailed.length ? ` (${proxyFailed.map((p) => `${p.status ?? p.error} ${p.label}`).join("; ")})` : ""}`);
    if (s.events.console.length) L.push("- Console:", ...s.events.console.map((c) => `  - ${c.type}: ${c.text}`));
    if (s.events.exceptions.length) L.push("- Exceptions:", ...s.events.exceptions.map((e) => `  - ${e}`));
    if (s.events.failed.length) L.push("- Failed requests:", ...s.events.failed.map((f) => `  - ${f.error}${f.blocked ? ` (${f.blocked})` : ""} ${f.url}`));
    if (s.events.httpErrors.length) L.push("- HTTP errors:", ...s.events.httpErrors.map((f) => `  - ${f.status} ${f.url}`));
    L.push("");
  }
  L.push("## Differences from the fixtures", "", ...diffs.map((d) => `${d.text}\n`));
  if (bridge.unmappedEntityKeys.length) L.push(`Unknown short keys in list_for_display: ${bridge.unmappedEntityKeys.join(", ")}`, "");
  return L.join("\n");
}

/* ------------------------------------------------------------------ */
/* Main                                                                */
/* ------------------------------------------------------------------ */

async function runLiveShots(options) {
  const opts = { ...defaults, ...options };
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const outDir = privateOutputDirectory(opts.out || join(PRIVATE_DIR, stamp), "--out");
  const haUrl = resolveHaUrl(opts["ha-url"] || undefined, process.env, opts.config);
  const bundle = join(ROOT, "dist", "massha-card.js");
  if (!existsSync(bundle)) throw new Error("dist/massha-card.js missing: run npm run build");
  const scrub = createScrubber([process.env.HOMEASSISTANT_TOKEN]);

  const log = line => console.log(scrub(line));
  const sizes = String(opts.sizes).split(",").map((s) => {
    const [width, height] = s.trim().split("x").map(Number);
    if (!width || !height) throw new Error(`invalid size ${s}`);
    return { width, height };
  });
  const views = String(opts.views).split(",").map((v) => v.trim()).filter(Boolean);
  for (const view of views) if (!ALL_VIEWS.includes(view)) throw new Error(`unknown view ${view}`);

  const live = await startLivePreview({ haUrl, port: 0, language: opts.lang || undefined, logDir: outDir, quiet: true });
  const defaultTheme = live.bridge.themes.default_theme && live.bridge.themes.default_theme !== "default" ? live.bridge.themes.default_theme : "ha";
  const themes = (opts.themes ? String(opts.themes).split(",").map((t) => t.trim()).filter(Boolean) : [`${defaultTheme}:light`, `${defaultTheme}:dark`]).map(scrub);
  const shots = [];
  let probe;
  try {
    await withBrowser({ chrome: opts.chrome }, async cdp => {
      const pageUrl = (query) => `${live.url}/live/?${new URLSearchParams({ shot: "1", ...query })}`;

      // 1. Probe: registry facts and every read the card uses, timed.
      const probePage = await livePage(cdp, pageUrl({ theme: themes[0], tab: "now_playing", width: "760" }), { width: 1280, height: 800 });
      await probePage.eval(`(${pageSettle.toString()})(15000)`);
      probe = await probePage.eval(`(${pageProbe.toString()})(${JSON.stringify(LIBRARY_TYPES)})`);
      await probePage.close();
      log(`probe: player ${probe.selectedPlayer}, config entry ${probe.resolvedEntry === probe.expectedEntries[0] ? "ok" : "MISMATCH"}, query derived`);
      const usable = (p) => !["unavailable", "unknown", "off", "missing"].includes(p.state);
      const viewPlayer = {
        foreign: probe.players.find((p) => usable(p) && p.active_queue === "null")?.id,
        empty: probe.players.find((p) => usable(p) && !p.has_title)?.id,
      };
      const blockedPlayer = probe.players.find((p) => !["unavailable", "unknown", "off", "missing"].includes(p.state) && p.has_title && (p.supported_features & 1) && (p.supported_features & 16384))?.id;

      // 2. Views.
      const ctx = { query: probe.query, album: probe.album };
      for (const view of views) {
        if (view === "album" && !probe.album) continue;
        if ((view === "foreign" || view === "empty") && !viewPlayer[view]) {
          log(`skip ${view}: no matching player`);
          continue;
        }
        const viewThemes = view === "blocked" ? [themes.at(-1)] : view === "foreign" || view === "empty" ? [themes[0]] : themes;
        const viewSizes = view === "blocked" ? [sizes.at(-1)] : sizes;
        for (const theme of viewThemes) {
          for (const size of viewSizes) {
            const query = view === "speakers" ? { theme, panel: "speakers" } : { theme, tab: VIEW_TAB[view] };
            if (size.width > 600) query.width = "760";
            if (opts.lang) query.lang = opts.lang;
            if (view === "blocked" && blockedPlayer) query.player = blockedPlayer;
            if (viewPlayer[view]) query.player = viewPlayer[view];
            const name = screenshotName(view, theme, `${size.width}x${size.height}`, scrub);
            const file = join(outDir, `${name}.png`);
            const seqBefore = live.bridge.seq;
            const shot = { scenario: view, theme, size: `${size.width}x${size.height}`, file, readyMs: 0, info: null, events: null, calls: [], proxy: [] };
            let page;
            try {
              page = await livePage(cdp, pageUrl(query), size);
              shot.readyMs = page.readyMs;
              shot.info = await page.eval(`(async () => { ${pageSettle.toString()}; return (${pageView.toString()})(${JSON.stringify(view)}, ${JSON.stringify(ctx)}); })()`);
              const { data } = await page.send("Page.captureScreenshot", { format: "png" });
              writePrivateFile(file, Buffer.from(data, "base64"));
              log(`screenshot: ${file}`);
            } catch (err) {
              shot.error = scrub(err?.message ?? String(err));
              console.warn(scrub(`  ${name}: ${shot.error}`));
            } finally {
              shot.events = page?.events ?? { console: [], exceptions: [], failed: [], httpErrors: [] };
              await page?.close();
            }
            const entries = live.bridge.log.filter((e) => e.seq > seqBefore);
            shot.calls = entries.filter((e) => e.kind !== "proxy").map((e) => ({ label: e.label, allowed: e.allowed, ok: e.ok, ms: e.ms, error: e.error, reason: e.reason }));
            shot.proxy = entries.filter((e) => e.kind === "proxy").map((e) => ({ label: e.label, ok: e.ok, status: e.status, error: e.error, ms: e.ms }));
            shots.push(shot);
          }
        }
      }
    });

    const diffs = formatDiffs(live.bridge);
    const meta = {
      time: new Date().toISOString(),
      haVersion: live.haVersion,
      language: opts.lang || live.bridge.language,
      themes,
      sizes: sizes.map((s) => `${s.width}x${s.height}`),
      bundleBytes: readFileSync(bundle).length,
    };
    const report = { meta, probe, shots, diffs: diffs.map((d) => ({ title: d.title, diff: d.diff })), unmappedEntityKeys: live.bridge.unmappedEntityKeys };
    writePrivateFile(join(outDir, "report.json"), scrub(JSON.stringify(report, null, 2)));
    writePrivateFile(join(outDir, "report.md"), scrub(reportMarkdown({ meta, probe, shots, diffs, bridge: live.bridge })));
    writePrivateFile(join(outDir, "raw-responses.json"), scrub(JSON.stringify(Object.fromEntries(live.bridge.raw), null, 1)));
    log(`report: ${join(outDir, "report.md")}`);
    return { outDir, report };
  } finally { await live.close(); }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { values } = parseArgs({ options: { ...Object.fromEntries(Object.keys(defaults).map(key => [key, { type: "string" }])), help: { type: "boolean", short: "h" } } });
    if (values.help) console.log(HELP);
    else await runLiveShots(values);
  } catch (err) {
    const scrub = createScrubber([process.env.HOMEASSISTANT_TOKEN]);
    console.error(scrub(`live shots: ${err?.message ?? err}`));
    process.exitCode = err instanceof UsageError ? 2 : 1;
  }
}
