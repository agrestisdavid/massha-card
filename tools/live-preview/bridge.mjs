// LiveBridge: holds the read-only Home Assistant view the browser page turns into `hass`
// (states, entity and device registry, language, themes) and executes the card's calls
// after the allowlist check. Talks to HA only through an injected client
// ({ call(msg), subscribeEvents(type, handler) }), so tests run without a network.
// Only what the card needs is kept: media players, the MA buttons, their registry
// entries and their devices without identifiers, connections or URLs. Cameras (access
// tokens), persons (locations), alarms and the rest of the house never reach the browser.

import { keepEntity, keepState, mapDevices, mapEntityRegistryDisplay, mapStates, minimalDevices, themeVars } from "./hass-store.mjs";
import { checkServiceCall, checkWsCommand } from "./policy.mjs";

export const BLOCKED_CODE = "live_preview_blocked";
const MAX_LOG = 5000;
const MAX_RAW_PER_LABEL = 40;

export class LiveBridge {
  /**
   * @param {object} options
   * @param {{ call(msg: object): Promise<any>, subscribeEvents(type: string, handler: Function): Promise<Function> }} options.ha
   * @param {string} [options.language] UI language override (default: HA core language)
   * @param {(text: string) => string} [options.scrub] public theme name mapping
   * @param {number} [options.flushMs] coalescing interval of state pushes
   * @param {(entry: object) => void} [options.onLog] receives every call-log entry
   */
  constructor({ ha, language, flushMs = 200, onLog, scrub = String } = {}) {
    if (!ha) throw new Error("LiveBridge needs a Home Assistant client");
    this.ha = ha;
    this.scrub = scrub;
    this.languageOverride = language;
    this.flushMs = flushMs;
    this.onLog = onLog;
    this.states = {};
    this.entities = {};
    this.devices = {};
    /** Full device registry (server side only); the browser gets minimalDevices(). */
    this.allDevices = {};
    this.unmappedEntityKeys = [];
    this.language = language ?? "en";
    this.themes = { default_theme: "default", default_dark_theme: null, themes: {} };
    this.connected = false;
    this.log = [];
    this.raw = new Map();
    this.seq = 0;
    this.listeners = new Set();
    this.pendingStates = new Map();
    this.flushTimer = undefined;
    this.ready = false;
    this.unsubscribers = [];
    this.refreshTimers = new Map();
  }

  /** Loads everything and subscribes to changes. */
  async start() {
    this.unsubscribers.push(
      await this.ha.subscribeEvents("state_changed", (event) => this.onStateChanged(event)),
      await this.ha.subscribeEvents("entity_registry_updated", () => this.scheduleRefresh("entities")),
      await this.ha.subscribeEvents("device_registry_updated", () => this.scheduleRefresh("devices")),
      await this.ha.subscribeEvents("themes_updated", () => this.scheduleRefresh("themes")),
    );
    const [states, entities, devices, themes, config] = await Promise.all([
      this.ha.call({ type: "get_states" }),
      this.ha.call({ type: "config/entity_registry/list_for_display" }),
      this.ha.call({ type: "config/device_registry/list" }),
      this.ha.call({ type: "frontend/get_themes" }),
      this.ha.call({ type: "get_config" }),
    ]);
    this.setEntities(entities);
    this.allDevices = mapDevices(devices);
    this.devices = minimalDevices(this.allDevices, this.entities);
    // Events that arrived while loading win over the snapshot.
    const merged = { ...mapStates(states), ...Object.fromEntries([...this.pendingStates].filter(([, s]) => s)) };
    for (const [id, s] of this.pendingStates) if (!s) delete merged[id];
    this.pendingStates.clear();
    this.states = this.keptStates(merged);
    this.setThemes(themes);
    // Only the language is kept from the core config.
    this.language = this.languageOverride ?? (typeof config?.language === "string" ? config.language : "en");
    this.connected = true;
    this.ready = true;
  }

  async stop() {
    clearTimeout(this.flushTimer);
    for (const timer of this.refreshTimers.values()) clearTimeout(timer);
    for (const unsubscribe of this.unsubscribers) await unsubscribe?.().catch?.(() => {});
    this.unsubscribers = [];
  }

  setEntities(message) {
    const { entities, unmappedKeys } = mapEntityRegistryDisplay(message);
    this.entities = Object.fromEntries(Object.entries(entities).filter(([, entry]) => keepEntity(entry)));
    this.unmappedEntityKeys = unmappedKeys;
  }

  /** The states the card may see (see keepState). */
  keptStates(states) {
    return Object.fromEntries(Object.entries(states).filter(([id]) => keepState(id, this.entities)));
  }

  setThemes(result) {
    this.themes = {
      default_theme: this.scrub(result?.default_theme ?? "default"),
      default_dark_theme: result?.default_dark_theme ? this.scrub(result.default_dark_theme) : null,
      themes: Object.fromEntries(Object.entries(result?.themes ?? {}).map(([name, def]) => [this.scrub(name), def])),
    };
  }

  /** The browser's initial view. */
  snapshot() {
    return {
      states: this.states,
      entities: this.entities,
      devices: this.devices,
      language: this.language,
      themes: {
        default_theme: this.themes.default_theme,
        default_dark_theme: this.themes.default_dark_theme,
        names: Object.keys(this.themes.themes),
      },
      connected: this.connected,
    };
  }

  /** CSS variables of a HA theme (`mode` light or dark); undefined for an unknown theme. */
  theme(name, mode) {
    if (!Object.hasOwn(this.themes.themes, name)) return undefined;
    const def = this.themes.themes[name];
    if (!def) return undefined;
    return { name, mode: mode === "dark" ? "dark" : "light", vars: themeVars(def, mode === "dark" ? "dark" : "light") };
  }

  /* -------------------------------------------------------------- */
  /* Push to the browser                                             */
  /* -------------------------------------------------------------- */

  /** listener(eventName, data); returns an unsubscribe function. */
  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  emit(name, data) {
    for (const listener of this.listeners) listener(name, data);
  }

  onStateChanged(event) {
    const id = event?.data?.entity_id;
    if (typeof id !== "string") return;
    // Before the registry is loaded only media players can be judged; buttons follow later.
    if (this.ready ? !keepState(id, this.entities) : !id.startsWith("media_player.") && !id.startsWith("button.")) return;
    this.pendingStates.set(id, event.data.new_state ?? null);
    if (!this.ready) return;
    this.flushTimer ??= setTimeout(() => this.flushStates(), this.flushMs);
  }

  flushStates() {
    this.flushTimer = undefined;
    if (this.pendingStates.size === 0) return;
    const changed = {};
    const removed = [];
    const states = { ...this.states };
    for (const [id, state] of this.pendingStates) {
      if (state) {
        states[id] = state;
        changed[id] = state;
      } else {
        delete states[id];
        removed.push(id);
      }
    }
    this.pendingStates.clear();
    this.states = states;
    this.emit("states", { changed, removed });
  }

  scheduleRefresh(kind) {
    clearTimeout(this.refreshTimers.get(kind));
    this.refreshTimers.set(
      kind,
      setTimeout(() => {
        this.refreshTimers.delete(kind);
        void this.refresh(kind).catch(() => {});
      }, 500),
    );
  }

  async refresh(kind) {
    if (kind === "entities") {
      this.setEntities(await this.ha.call({ type: "config/entity_registry/list_for_display" }));
      this.devices = minimalDevices(this.allDevices ?? {}, this.entities);
      this.emit("entities", this.entities);
      this.emit("devices", this.devices);
      // New MA buttons appear, entities that left the set disappear.
      const states = this.keptStates(mapStates(await this.ha.call({ type: "get_states" })));
      const removed = Object.keys(this.states).filter((id) => !states[id]);
      const changed = Object.fromEntries(Object.entries(states).filter(([id]) => !this.states[id]));
      this.states = states;
      if (removed.length || Object.keys(changed).length) this.emit("states", { changed, removed });
    } else if (kind === "devices") {
      this.allDevices = mapDevices(await this.ha.call({ type: "config/device_registry/list" }));
      this.devices = minimalDevices(this.allDevices, this.entities);
      this.emit("devices", this.devices);
    } else if (kind === "themes") {
      this.setThemes(await this.ha.call({ type: "frontend/get_themes" }));
      this.emit("themes", { names: Object.keys(this.themes.themes) });
    }
  }

  setConnected(connected) {
    this.connected = connected;
    this.emit("status", { connected });
  }

  /* -------------------------------------------------------------- */
  /* Calls from the card                                             */
  /* -------------------------------------------------------------- */

  record(entry) {
    const full = { seq: ++this.seq, at: new Date().toISOString(), ...entry };
    this.log.push(full);
    if (this.log.length > MAX_LOG) this.log.splice(0, this.log.length - MAX_LOG);
    this.onLog?.(full);
    return full;
  }

  keepRaw(label, request, response) {
    const list = this.raw.get(label) ?? [];
    if (list.length < MAX_RAW_PER_LABEL) list.push({ request, response });
    this.raw.set(label, list);
  }

  blocked(kind, label, reason, request) {
    this.record({ kind, label, allowed: false, ok: false, reason, request });
    return { error: { code: BLOCKED_CODE, message: `Live preview is read-only: ${reason}` } };
  }

  /**
   * hass.callService from the page. Resolves with `{ result }` (HA's `{context, response}`)
   * or `{ error: {code, message} }`; blocked calls never reach Home Assistant.
   */
  async callService(body) {
    const check = checkServiceCall(body);
    const label = typeof body?.domain === "string" && typeof body?.service === "string" ? `${body.domain}.${body.service}` : "invalid";
    const request = { data: body?.data, target: body?.target, returnResponse: body?.returnResponse };
    if (!check.allowed) return this.blocked("service", label, check.reason, request);
    const message = {
      type: "call_service",
      domain: body.domain,
      service: body.service,
      service_data: body.data ?? {},
      return_response: true,
    };
    if (body.target && Object.keys(body.target).length > 0) message.target = body.target;
    return this.execute("service", label, request, message);
  }

  /** hass.callWS from the page. */
  async callWs(body) {
    const check = checkWsCommand(body);
    const label = typeof body?.type === "string" ? `WS ${body.type}` : "WS invalid";
    if (!check.allowed) return this.blocked("ws", label, check.reason, body);
    const message = { type: body.type, entity_id: body.entity_id };
    if (body.media_content_id !== undefined) message.media_content_id = body.media_content_id;
    if (body.media_content_type !== undefined) message.media_content_type = body.media_content_type;
    return this.execute("ws", label, body, message);
  }

  async execute(kind, label, request, message) {
    const started = performance.now();
    try {
      const result = await this.ha.call(message);
      const ms = Math.round(performance.now() - started);
      this.record({ kind, label, allowed: true, ok: true, ms, request, size: JSON.stringify(result ?? null).length });
      this.keepRaw(label, request, kind === "service" ? result?.response : result);
      return { result };
    } catch (err) {
      const ms = Math.round(performance.now() - started);
      const error = { code: err?.code ?? "unknown_error", message: err?.message ?? String(err) };
      this.record({ kind, label, allowed: true, ok: false, ms, request, error });
      return { error };
    }
  }

  /** Records a forwarded (or refused) proxy request; `path` without the query string. */
  recordProxy(entry) {
    return this.record({ kind: "proxy", ...entry });
  }
}
