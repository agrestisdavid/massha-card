// Pure helpers that turn Home Assistant WebSocket answers into the shapes the HA frontend
// hands to cards as `hass.states`, `hass.entities` and `hass.devices`, plus theme variables.

/**
 * `config/entity_registry/list_for_display` -> `hass.entities`, mapped like the HA frontend
 * (compressed keys ei/di/ai/lb/tk/pl/ec/en/ic/hb/dp/hn). Unknown short keys (e.g. `np` in HA
 * 2026.11) are left out of the entries and only reported in `unmappedKeys`.
 */
export const ENTITY_DISPLAY_KEYS = Object.freeze({
  ei: "entity_id",
  di: "device_id",
  ai: "area_id",
  lb: "labels",
  tk: "translation_key",
  pl: "platform",
  en: "name",
  ic: "icon",
  hb: "hidden",
  dp: "display_precision",
  hn: "has_entity_name",
});

export function mapEntityRegistryDisplay(message) {
  const categories = message?.entity_categories ?? {};
  const entities = {};
  const unmapped = new Set();
  for (const raw of message?.entities ?? []) {
    if (!raw || typeof raw.ei !== "string") continue;
    const entry = {};
    for (const [short, value] of Object.entries(raw)) {
      if (short === "ec") {
        entry.entity_category = categories[value] ?? null;
      } else if (Object.hasOwn(ENTITY_DISPLAY_KEYS, short)) {
        entry[ENTITY_DISPLAY_KEYS[short]] = value;
      } else {
        unmapped.add(short);
      }
    }
    entities[raw.ei] = entry;
  }
  return { entities, unmappedKeys: [...unmapped].sort() };
}

/** `config/device_registry/list` -> `hass.devices` (keyed by id, entries unchanged). */
export function mapDevices(list) {
  const devices = {};
  for (const device of Array.isArray(list) ? list : []) {
    if (device && typeof device.id === "string") devices[device.id] = device;
  }
  return devices;
}

const MA_PLATFORM = "music_assistant";

/** Registry entries the card needs: media players and the buttons of Music Assistant. */
export function keepEntity(entry) {
  const id = entry?.entity_id;
  if (typeof id !== "string") return false;
  return id.startsWith("media_player.") || (id.startsWith("button.") && entry.platform === MA_PLATFORM);
}

/** States the card needs: every media player, buttons only of Music Assistant. */
export function keepState(entityId, entities) {
  if (entityId.startsWith("media_player.")) return true;
  return entityId.startsWith("button.") && entities?.[entityId]?.platform === MA_PLATFORM;
}

/** Device fields the card (and the fixture comparison) use; no identifiers, connections or URLs. */
export const DEVICE_FIELDS = Object.freeze(["id", "name", "name_by_user", "config_entries", "primary_config_entry", "area_id", "manufacturer", "model"]);

/** Devices referenced by the kept entities, reduced to DEVICE_FIELDS. */
export function minimalDevices(devices, entities) {
  const wanted = new Set(Object.values(entities ?? {}).map((e) => e?.device_id).filter(Boolean));
  const out = {};
  for (const id of wanted) {
    const device = devices?.[id];
    if (!device) continue;
    out[id] = Object.fromEntries(DEVICE_FIELDS.filter((key) => key in device).map((key) => [key, device[key]]));
  }
  return out;
}

/** `get_states` -> `hass.states`. */
export function mapStates(list) {
  const states = {};
  for (const state of Array.isArray(list) ? list : []) {
    if (state && typeof state.entity_id === "string") states[state.entity_id] = state;
  }
  return states;
}

function hexToRgb(value) {
  const match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value.trim());
  if (!match) return undefined;
  let hex = match[1];
  if (hex.length === 3) hex = [...hex].map((c) => c + c).join("");
  const n = Number.parseInt(hex, 16);
  return `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`;
}

/**
 * CSS variables of a HA theme for light or dark mode, like the HA frontend's
 * applyThemesOnElement: base rules, then `modes[mode]` on top; every key gets a `--` prefix
 * and hex colors an additional `--rgb-<key>`. HA's own default (dark) variables are not
 * included: the page lays them underneath.
 */
export function themeVars(theme, mode) {
  if (!theme || typeof theme !== "object") return {};
  const { modes, ...base } = theme;
  const rules = { ...base, ...(modes && typeof modes === "object" ? (modes[mode] ?? {}) : {}) };
  const vars = {};
  for (const [key, raw] of Object.entries(rules)) {
    if (raw === null || raw === undefined || typeof raw === "object") continue;
    const value = String(raw);
    vars[`--${key}`] = value;
    const rgb = hexToRgb(value);
    if (rgb && !key.startsWith("rgb-")) vars[`--rgb-${key}`] = rgb;
  }
  return vars;
}
