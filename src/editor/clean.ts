// Converts between form values and canonical card settings without dropping Lovelace fields.
// Invalid values are preserved so the editor can report them rather than silently changing them.

import {
  CARD_FIELDS,
  DEFAULT_HOME_ICON,
  DEFAULT_HOME_PATH,
  DEFAULT_HOME_TITLE,
  DEFAULT_LAYOUT,
  MAX_SEARCH_LIMIT,
  KNOWN_KEYS,
  isLayoutSetting,
  isTabValue,
  layoutSetting,
  navEntries,
} from "../config.ts";
import { isOneOf, isRecord } from "../core/values.ts";
import { DEFAULT_NAV_IDS, NAV_IDS, type PanelNavId } from "../types.ts";

export type ConfigObject = Record<string, unknown>;

function cleanString(value: unknown): unknown {
  if (typeof value !== "string") return value ?? undefined;
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
}

function cleanList(value: unknown): unknown {
  if (!Array.isArray(value)) return value ?? undefined;
  const items: unknown[] = [];
  for (const entry of value) {
    const item = cleanString(entry);
    if (item !== undefined && !items.includes(item)) items.push(item);
  }
  return items.length > 0 ? items : undefined;
}

function isDefaultTabs(value: unknown): boolean {
  return Array.isArray(value) && value.length === DEFAULT_NAV_IDS.length && value.every((id, i) => id === DEFAULT_NAV_IDS[i]);
}

/** A valid `tabs` list in the new form (former values resolved); other values unchanged. */
function cleanTabs(value: unknown): unknown {
  const list = cleanList(value);
  if (!Array.isArray(list) || !list.every(isTabValue)) return list;
  const entries = navEntries(list);
  return isDefaultTabs(entries) ? undefined : entries;
}

function cleanLimit(value: unknown): unknown {
  if (value === null || value === undefined || value === "") return undefined;
  if (typeof value !== "number") return value;
  if (Number.isNaN(value)) return undefined;
  return Math.min(MAX_SEARCH_LIMIT, Math.max(1, Math.round(value)));
}

/** `home_path` of the form: emptied = "" (no link), the default `/` = not written. */
function cleanHomePath(input: ConfigObject): unknown {
  if (!Object.hasOwn(input, "home_path")) return undefined;
  const value = input.home_path;
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") return value;
  const trimmed = value.trim();
  return trimmed === DEFAULT_HOME_PATH ? undefined : trimmed;
}

/** Visible navigation entries of a (cleaned) config: those of its valid `tabs`, else all entries. */
export function visibleTabs(config: ConfigObject): PanelNavId[] {
  const tabs = config.tabs;
  return Array.isArray(tabs) && tabs.length > 0 && tabs.every(isTabValue) ? navEntries(tabs) : [...DEFAULT_NAV_IDS];
}

/** Clean configuration from form values (see the file comment). Never mutates `input`. */
export function cleanConfig(input: ConfigObject): ConfigObject {
  const values: Record<(typeof CARD_FIELDS)[number], unknown> = {
    entity: cleanString(input.entity),
    players: cleanList(input.players),
    layout: cleanString(input.layout),
    tabs: cleanTabs(input.tabs),
    default_tab: cleanString(input.default_tab),
    home_title: cleanString(input.home_title),
    home_icon: cleanString(input.home_icon),
    home_path: cleanHomePath(input),
    search_limit: cleanLimit(input.search_limit),
    panel_height: cleanString(input.panel_height),
    config_entry_id: cleanString(input.config_entry_id),
  };
  if (isLayoutSetting(values.layout)) values.layout = layoutSetting(values.layout);
  if (values.layout === DEFAULT_LAYOUT) values.layout = undefined;
  if (values.home_title === DEFAULT_HOME_TITLE) values.home_title = undefined;
  if (values.home_icon === DEFAULT_HOME_ICON) values.home_icon = undefined;
  if (values.default_tab === "speakers") values.default_tab = undefined;
  const start = values.default_tab;
  if (isOneOf(NAV_IDS, start) && !visibleTabs({ tabs: values.tabs }).includes(start)) values.default_tab = undefined;

  const out: ConfigObject = {};
  if (input.type !== undefined) out.type = input.type;
  for (const key of CARD_FIELDS) {
    if (values[key] !== undefined) out[key] = values[key];
  }
  for (const [key, value] of Object.entries(input)) {
    if (!KNOWN_KEYS.has(key) && value !== undefined) out[key] = value;
  }
  return out;
}

/**
 * Values shown in the form: the config plus the visible defaults of `tabs`, `layout` and
 * `home_path`, with former values in their new form.
 */
export function formData(config: ConfigObject): ConfigObject {
  const data = { ...config };
  data.tabs = visibleTabs(config);
  data.layout = isLayoutSetting(config.layout) ? layoutSetting(config.layout) : (config.layout ?? DEFAULT_LAYOUT);
  if (data.home_path === undefined) data.home_path = DEFAULT_HOME_PATH;
  if (data.default_tab === "speakers") delete data.default_tab;
  return data;
}

/** Deep equality for JSON-like values; key order does not matter. */
export function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, i) => sameValue(item, b[i]));
  }
  if (!isRecord(a) || !isRecord(b)) return Number.isNaN(a) && Number.isNaN(b);
  const keys = Object.keys(a).filter((key) => a[key] !== undefined);
  return keys.length === Object.keys(b).filter((key) => b[key] !== undefined).length &&
    keys.every((key) => sameValue(a[key], b[key]));
}
