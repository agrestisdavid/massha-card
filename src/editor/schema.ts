// Builds the localized HA form schema, including the flattened advanced settings.

import { CARD_FIELDS, DEFAULT_HOME_ICON, DEFAULT_HOME_TITLE, DEFAULT_SEARCH_LIMIT, MAX_SEARCH_LIMIT } from "../config.ts";
import { MA_PLATFORM } from "../core/players.ts";
import { t as tCommon } from "../i18n/common.ts";
import { t as tPanel } from "../i18n/panel.ts";
import { isOneOf } from "../core/values.ts";
import { t } from "../i18n/editor.ts";
import { languageOf } from "../i18n/index.ts";
import { TABLET_MIN_PX } from "../panel/layout/mode.ts";
import { DEFAULT_NAV_IDS, LAYOUT_SETTINGS, NAV_IDS, type HomeAssistant, type PanelNavId } from "../types.ts";

type Hass = Pick<HomeAssistant, "locale" | "language"> | undefined;

interface SelectOption {
  value: string;
  label: string;
}

/** A form field backed by an HA selector (subset of HaFormSelector). */
export interface SelectorField {
  name: FieldName;
  selector: Record<string, unknown>;
  /** ha-form shows it as placeholder for optional fields; it is never written. */
  default?: number | string;
}

/** A collapsible section; `flatten` keeps its fields at the top level of the config. */
export interface ExpandableField {
  name: "advanced";
  type: "expandable";
  flatten: true;
  expanded: boolean;
  icon: string;
  schema: SelectorField[];
}

export type EditorField = SelectorField | ExpandableField;

/** Names of all schema entries, including the section. */
export const FIELD_NAMES = [...CARD_FIELDS, "advanced"] as const;
type FieldName = (typeof FIELD_NAMES)[number];

/** Entity filter for Music Assistant players (selector `filter`). */
export const MA_PLAYER_FILTER = { domain: "media_player", integration: MA_PLATFORM } as const;

/** Localized navigation entries in the canonical order, or in the order of `tabs`. */
function tabOptions(hass: Hass, tabs: readonly PanelNavId[] = NAV_IDS): SelectOption[] {
  return tabs.map((id) => ({
    value: id,
    label: id === "playlists" || id === "podcasts" || id === "folders" ? tPanel(hass, `nav.${id}`) : tCommon(hass, `tab.${id}`),
  }));
}

/** Start views: the visible entries, then the full-card player. */
export function startOptions(hass: Hass, tabs: readonly PanelNavId[] = DEFAULT_NAV_IDS): SelectOption[] {
  return [...tabOptions(hass, tabs), { value: "now_playing", label: t(hass, "start.now_playing") }];
}

/** Localized options of `layout` (auto, phone, wide). */
function layoutOptions(hass: Hass): SelectOption[] {
  return LAYOUT_SETTINGS.map((id) => ({ value: id, label: t(hass, `layout.${id}`) }));
}

export interface SchemaOptions {
  /** Visible navigation entries; the start view offers only these. Default: all entries. */
  tabs?: readonly PanelNavId[];
  /** Open the "Advanced" section (e.g. because config_entry_id or panel_height is set). */
  advancedExpanded?: boolean;
}

/** Builds the ha-form schema in the language of `hass`. */
export function buildSchema(hass: Hass, options: SchemaOptions = {}): EditorField[] {
  const visible = options.tabs && options.tabs.length > 0 ? options.tabs : DEFAULT_NAV_IDS;
  return [
    { name: "entity", selector: { entity: { filter: { ...MA_PLAYER_FILTER } } } },
    { name: "players", selector: { entity: { multiple: true, reorder: true, filter: { ...MA_PLAYER_FILTER } } } },
    { name: "layout", selector: { select: { mode: "dropdown", options: layoutOptions(hass) } } },
    { name: "tabs", selector: { select: { multiple: true, reorder: true, options: tabOptions(hass) } } },
    { name: "default_tab", selector: { select: { mode: "dropdown", options: startOptions(hass, visible) } } },
    { name: "home_title", selector: { text: {} }, default: DEFAULT_HOME_TITLE },
    { name: "home_icon", selector: { icon: { placeholder: DEFAULT_HOME_ICON } } },
    { name: "home_path", selector: { text: {} } },
    {
      name: "search_limit",
      selector: { number: { min: 1, max: MAX_SEARCH_LIMIT, step: 1, mode: "box" } },
      default: DEFAULT_SEARCH_LIMIT,
    },
    {
      name: "advanced",
      type: "expandable",
      flatten: true,
      expanded: Boolean(options.advancedExpanded),
      icon: "mdi:tune-variant",
      schema: [
        { name: "panel_height", selector: { text: {} } },
        { name: "config_entry_id", selector: { config_entry: { integration: MA_PLATFORM } } },
      ],
    },
  ];
}

/** Cache key for buildSchema(): language and options. */
export function schemaKey(hass: Hass, options: SchemaOptions = {}): string {
  return `${languageOf(hass)}|${(options.tabs ?? DEFAULT_NAV_IDS).join(",")}|${options.advancedExpanded ? 1 : 0}`;
}

function isFieldName(name: unknown): name is FieldName {
  return isOneOf(FIELD_NAMES, name);
}

/** Label for a schema entry (ha-form `computeLabel`). Unknown names are returned as they are. */
export function fieldLabel(hass: Hass, name: string | undefined): string {
  if (!isFieldName(name)) return name ?? "";
  return t(hass, `label.${name}`);
}

export const HOME_ICON_EXAMPLES = `${DEFAULT_HOME_ICON}, mdi:home-assistant`;

/** Helper text for a schema entry (ha-form `computeHelper`); undefined for unknown names. */
export function fieldHelper(hass: Hass, name: string | undefined): string | undefined {
  if (!isFieldName(name)) return undefined;
  if (name === "home_icon") return HOME_ICON_EXAMPLES;
  return t(hass, `helper.${name}`, {
    max: MAX_SEARCH_LIMIT,
    default: DEFAULT_SEARCH_LIMIT,
    width: TABLET_MIN_PX,
    title: DEFAULT_HOME_TITLE,
  });
}

/** All selector fields of a schema, sections flattened, in order. */
export function selectorFields(schema: readonly EditorField[]): SelectorField[] {
  return schema.flatMap((field) => ("type" in field ? field.schema : [field]));
}
