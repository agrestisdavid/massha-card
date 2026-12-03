// Texts shared by the card shell, the API layer and common components.
import type { MediaItem, SearchCategory } from "../api/types.ts";
import { localizer, type Keys } from "./index.ts";
import type { LocaleSource } from "./languages.ts";

export const t = localizer("common");
export type CommonKey = Keys<"common">;
export type CategoryLabel = `types.${SearchCategory}`;

/** A category inside a filter, empty-state message or action name (not a standalone label). */
export function categoryWord(hass: LocaleSource, label: CategoryLabel): string {
  const category = label.slice("types.".length) as SearchCategory;
  return t(hass, `types.in_sentence.${category}`);
}

/** Name of an item for button names: tracks by name, everything else with its type. */
export function itemName(hass: LocaleSource, item: Pick<MediaItem, "name" | "mediaType">): string {
  if (item.mediaType === "track") return item.name;
  return t(hass, "item.typed", { type: t(hass, `type.in_sentence.${item.mediaType}`), name: item.name });
}
