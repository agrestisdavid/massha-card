// Live preview page: <massha-card> with a read-only `hass` built from the local bridge.
// The page never talks to Home Assistant and never sees the long-lived token; every call
// goes to the local server, which applies the allowlist (tools/live-preview/policy.mjs).
//
// URL parameters:
//   theme=<HA theme name>:light|dark | ha:light | ha:dark   (default: HA's default theme, light)
//   lang=de|en (default: HA language)  tab=discover|search|library|favorites|now_playing (start view)
//   panel=speakers (also tab=speakers) opens the speaker sheet after mounting
//   player=media_player.…  width=<card px>  shot=1 (only the card)  config=<JSON>

import { openStartPanel, previewNavigation, previewPosition } from "./navigation.js";
import "/dev/shims.js";
import { THEMES } from "/dev/themes.js";
import "/dist/massha-card.js";

const params = new URLSearchParams(location.search);
const $ = (id) => document.getElementById(id);

/** Rejects like HA's websocket client: with a plain `{code, message}` object. */
async function post(path, body) {
  // Number of bridge calls in flight; the screenshot driver waits for 0.
  window.__masshaLivePending = (window.__masshaLivePending ?? 0) + 1;
  try {
    let res;
    try {
      res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    } catch (err) {
      throw { code: "bridge_unreachable", message: String(err?.message ?? err) };
    }
    const json = await res.json().catch(() => ({ error: { code: "bad_response", message: `HTTP ${res.status}` } }));
    if (json.error) throw json.error;
    return json.result;
  } finally {
    window.__masshaLivePending -= 1;
  }
}

async function getJson(path) {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return res.json();
}

/* ------------------------------------------------------------------ */
/* Themes                                                              */
/* ------------------------------------------------------------------ */

const appliedVars = new Set();

/** "my-theme:dark" -> { name: "my-theme", mode: "dark" }; "ha:light" -> HA default. */
function parseThemeSpec(spec, fallbackName) {
  const value = String(spec ?? "");
  const cut = value.lastIndexOf(":");
  const name = cut > 0 ? value.slice(0, cut) : value || fallbackName;
  const modePart = cut > 0 ? value.slice(cut + 1) : "light";
  return { name: name || "ha", mode: modePart === "dark" ? "dark" : "light" };
}

async function applyLiveTheme(spec, fallbackName) {
  const { name, mode } = parseThemeSpec(spec, fallbackName);
  const root = document.documentElement;
  for (const key of appliedVars) root.style.removeProperty(key);
  appliedVars.clear();
  const set = (vars) => {
    for (const [key, value] of Object.entries(vars)) {
      root.style.setProperty(key, value);
      appliedVars.add(key);
    }
  };
  // HA's own default variables underneath, like the HA frontend (dark styles in dark mode).
  set((mode === "dark" ? THEMES.dark : THEMES.light).vars);
  if (name !== "ha") {
    const theme = await getJson(`/live/api/theme?name=${encodeURIComponent(name)}&mode=${mode}`);
    set(theme.vars);
  }
  root.style.colorScheme = mode;
  return { name, mode, darkMode: mode === "dark" };
}

/* ------------------------------------------------------------------ */
/* hass                                                                */
/* ------------------------------------------------------------------ */

function createLiveHass(snapshot, { language, darkMode, themeName, onChange, onLog }) {
  let states = snapshot.states;
  let entities = snapshot.entities;
  let devices = snapshot.devices;
  let hass;

  async function callService(domain, service, data, target, notifyOnError, returnResponse) {
    const started = performance.now();
    const entry = { kind: "service", label: `${domain}.${service}`, data, target, returnResponse: Boolean(returnResponse) };
    try {
      const result = await post("/live/api/service", { domain, service, data, target, returnResponse: Boolean(returnResponse) });
      onLog({ ...entry, ok: true, ms: Math.round(performance.now() - started) });
      return result;
    } catch (err) {
      onLog({ ...entry, ok: false, error: err, ms: Math.round(performance.now() - started) });
      throw err;
    }
  }

  async function callWS(msg) {
    const started = performance.now();
    const entry = { kind: "ws", label: `WS ${msg?.type}`, data: msg };
    try {
      const result = await post("/live/api/ws", msg);
      onLog({ ...entry, ok: true, ms: Math.round(performance.now() - started) });
      return result;
    } catch (err) {
      onLog({ ...entry, ok: false, error: err, ms: Math.round(performance.now() - started) });
      throw err;
    }
  }

  function build() {
    hass = {
      states,
      entities,
      devices,
      locale: {
        language,
        number_format: "language",
        time_format: "language",
        date_format: "language",
        first_weekday: "language",
        time_zone: "local",
      },
      language,
      selectedLanguage: null,
      themes: {
        default_theme: snapshot.themes.default_theme,
        default_dark_theme: snapshot.themes.default_dark_theme,
        themes: {},
        darkMode,
        theme: themeName,
      },
      selectedTheme: { theme: themeName, dark: darkMode },
      user: { id: "live-preview", name: "Live preview", is_admin: false, is_owner: false },
      connected: true,
      callService,
      callWS,
      hassUrl: (path = "") => path,
    };
    return hass;
  }

  const publish = () => onChange(build());
  build();
  return {
    get hass() {
      return hass;
    },
    applyStates({ changed = {}, removed = [] }) {
      states = { ...states, ...changed };
      for (const id of removed) delete states[id];
      publish();
    },
    setEntities(next) {
      entities = next;
      publish();
    },
    setDevices(next) {
      devices = next;
      publish();
    },
    setLanguage(next) {
      language = next;
      publish();
    },
    setTheme(dark, name) {
      darkMode = dark;
      themeName = name;
      publish();
    },
  };
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

function addLog(entry) {
  const li = document.createElement("li");
  if (entry.error?.code === "live_preview_blocked") li.className = "blocked";
  const status = entry.ok ? `ok ${entry.ms} ms` : `${entry.error?.code ?? "error"}: ${entry.error?.message ?? ""}`;
  li.textContent = `${new Date().toLocaleTimeString()}  ${entry.label}  ${status}\n${JSON.stringify(entry.data ?? {})}${entry.target ? ` target ${JSON.stringify(entry.target)}` : ""}`;
  $("log").prepend(li);
  (window.__masshaLiveCalls ??= []).push(entry);
}

async function waitForStable(root, imageMs = 3000) {
  const pending = [];
  const walk = (node) => {
    if (node.updateComplete) pending.push(node.updateComplete);
    const children = node.shadowRoot ? [...node.shadowRoot.querySelectorAll("*")] : [];
    for (const child of [...(node.querySelectorAll?.("*") ?? []), ...children]) walk(child);
  };
  for (let round = 0; round < 3; round++) {
    pending.length = 0;
    walk(root);
    await Promise.all(pending);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  }
  await document.fonts?.ready;
  const images = [];
  const collect = (node) => {
    if (node.tagName === "IMG" && !node.complete) {
      images.push(
        new Promise((r) => {
          node.addEventListener("load", r, { once: true });
          node.addEventListener("error", r, { once: true });
        }),
      );
    }
    if (node.shadowRoot) node.shadowRoot.querySelectorAll("*").forEach(collect);
  };
  collect(root);
  await Promise.race([Promise.all(images), new Promise((r) => setTimeout(r, imageMs))]);
}

async function main() {
  const snapshot = await getJson("/live/api/snapshot");
  const defaultTheme = snapshot.themes.default_theme && snapshot.themes.default_theme !== "default" ? snapshot.themes.default_theme : "ha";
  const state = {
    theme: params.get("theme") ?? `${defaultTheme}:light`,
    lang: params.get("lang") ?? "",
    ...previewNavigation(params),
    width: params.get("width") ?? "",
    shot: params.get("shot") === "1",
    player: params.get("player") ?? "",
  };
  let extraConfig = {};
  try {
    extraConfig = params.get("config") ? JSON.parse(params.get("config")) : {};
  } catch (err) {
    console.error("live preview: invalid config parameter", err);
  }

  if (state.shot) document.body.classList.add("shot");
  const themeSel = $("theme");
  for (const spec of ["ha:light", "ha:dark", ...snapshot.themes.names.flatMap((n) => [`${n}:light`, `${n}:dark`])]) {
    themeSel.add(new Option(spec.replace(/:(light|dark)$/, (m, mode) => (mode === "dark" ? " (dark)" : " (light)")), spec));
  }
  for (const tab of ["discover", "search", "library", "favorites", "radio", "audiobooks", "now_playing"]) $("tab").add(new Option(tab, tab));
  themeSel.value = state.theme;
  $("lang").value = state.lang;
  $("tab").value = state.tab;
  $("width").value = state.width;
  const setWidth = (width) =>
    document.documentElement.style.setProperty("--stage-width", width ? `${width}px` : state.shot ? "100%" : "760px");
  setWidth(state.width);

  const theme = await applyLiveTheme(state.theme, defaultTheme);
  const card = document.createElement("massha-card");
  const live = createLiveHass(snapshot, {
    language: state.lang || snapshot.language,
    darkMode: theme.darkMode,
    themeName: theme.name === "ha" ? "default" : theme.name,
    onChange: (hass) => {
      card.hass = hass;
    },
    onLog: addLog,
  });
  card.setConfig({ type: "custom:massha-card", default_tab: state.tab, ...extraConfig });
  card.hass = live.hass;
  $("stage").append(card);
  if (state.player) card.selectPlayer(state.player);
  await openStartPanel(card, state.panel);

  const events = new EventSource("/live/api/events");
  events.addEventListener("states", (ev) => live.applyStates(JSON.parse(ev.data)));
  events.addEventListener("entities", (ev) => live.setEntities(JSON.parse(ev.data)));
  events.addEventListener("devices", (ev) => live.setDevices(JSON.parse(ev.data)));
  events.addEventListener("status", (ev) => {
    const { connected } = JSON.parse(ev.data);
    $("status").textContent = connected ? "LIVE · read-only" : "HA disconnected";
    $("status").classList.toggle("off", !connected);
  });

  const update = () => {
    const p = new URLSearchParams(location.search);
    for (const key of ["theme", "lang", "tab", "panel", "width"]) {
      if (state[key]) p.set(key, state[key]);
      else p.delete(key);
    }
    history.replaceState(null, "", `${location.pathname}?${p}`);
  };
  themeSel.addEventListener("change", async (ev) => {
    state.theme = ev.target.value;
    const next = await applyLiveTheme(state.theme, defaultTheme);
    live.setTheme(next.darkMode, next.name === "ha" ? "default" : next.name);
    update();
  });
  $("lang").addEventListener("change", (ev) => {
    state.lang = ev.target.value;
    live.setLanguage(state.lang || snapshot.language);
    update();
  });
  $("tab").addEventListener("change", (ev) => {
    state.tab = ev.target.value;
    state.panel = "";
    card.shadowRoot?.querySelector("massha-panel-layout")?.closeSpeakers(false);
    card.openTab(state.tab);
    update();
  });
  $("width").addEventListener("change", (ev) => {
    state.width = ev.target.value;
    setWidth(state.width);
    update();
  });

  window.masshaLive = { card, live, snapshot, theme, position: () => previewPosition(card), waitForStable: (ms) => waitForStable(card, ms) };
  await waitForStable(card);
  window.__masshaReady = true;
  document.dispatchEvent(new CustomEvent("massha-live-ready"));
}

main().catch((err) => {
  console.error(err);
  window.__masshaError = String(err?.stack ?? err);
  const pre = document.createElement("pre");
  pre.style.cssText = "color:#b00020;padding:16px;white-space:pre-wrap";
  pre.textContent = String(err?.stack ?? err);
  document.body.prepend(pre);
});
