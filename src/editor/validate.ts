// Validation for the editor: the same rules as the card (validateConfig from config.ts), but
// with a message in the user's language. Home Assistant shows the message above its code
// editor and switches to it when setConfig() of the editor throws.

import { CARD_FIELDS, MAX_SEARCH_LIMIT, validateConfig } from "../config.ts";
import { isOneOf, isRecord } from "../core/values.ts";
import { t } from "../i18n/editor.ts";
import { NAV_IDS, type HomeAssistant, type ResolvedConfig } from "../types.ts";
import { visibleTabs } from "./clean.ts";
import { fieldLabel, HOME_ICON_EXAMPLES } from "./schema.ts";

type Hass = Pick<HomeAssistant, "locale" | "language"> | undefined;

function keyOf(message: string): (typeof CARD_FIELDS)[number] | undefined {
  const key = /'(\w+)'/.exec(message)?.[1];
  return isOneOf(CARD_FIELDS, key) ? key : undefined;
}

/** Localized text for an error thrown by validateConfig(config). */
export function localizeConfigError(hass: Hass, config: unknown, error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (!isRecord(config)) return t(hass, "error.object");
  const key = keyOf(message);
  if (!key) return message;
  const field = t(hass, "error.field", { label: fieldLabel(hass, key), key });
  if (key === "home_icon") return `${field}: ${HOME_ICON_EXAMPLES}`;
  const tabs = key === "default_tab" ? visibleTabs(config) : NAV_IDS;
  return t(hass, `error.${key}`, { field, tabs: tabs.join(", "), max: MAX_SEARCH_LIMIT });
}

/** Runs validateConfig(); throws an Error with a localized message when it fails. */
export function assertEditorConfig(hass: Hass, config: unknown): ResolvedConfig {
  try {
    return validateConfig(config);
  } catch (error) {
    throw new Error(localizeConfigError(hass, config, error));
  }
}
