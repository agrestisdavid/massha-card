// Texts shared by the card shell, the API layer and the common components.

import type { MediaItem } from "../api/types.ts";
import type { HomeAssistant } from "../types.ts";
import { createLocalize, languageOf, type Translations } from "./index.ts";

const en = {
  "card.name": "Music Assistant (massha)",
  "card.description": "Minimal Music Assistant card that works through the Home Assistant connection.",
  "tab.search": "Search",
  "tab.library": "Library",
  "tab.speakers": "Speakers",
  "tab.favorites": "Favorites",
  "tab.discover": "Discover",
  "tab.radio": "Radio",
  "tab.audiobooks": "Audiobooks",

  "guard.no_hass": "Not connected to Home Assistant",
  "guard.no_player": "No speaker selected",
  "guard.missing": "{name} was not found",
  "guard.unavailable": "{name} is unavailable",
  "guard.unsupported": "{name} does not support this",
  "error.service": "Failed: {message}",
  "error.no_config_entry": "Music Assistant was not found. Set config_entry_id in the card.",
  "error.config_entry": "This Music Assistant instance (config_entry_id) does not exist in Home Assistant.",
  "error.entry_not_loaded": "Music Assistant is not ready yet. Try again in a moment.",
  "error.no_queue": "This speaker has no active Music Assistant queue.",
  "error.not_found": "Music Assistant could not find this.",
  "error.unavailable": "The speaker is unavailable.",
  "error.invalid": "Home Assistant rejected the request.",
  "error.unauthorized": "Your user is not allowed to do this.",
  "error.connection": "The connection to Home Assistant was lost.",
  "error.timeout": "Music Assistant did not answer in time.",
  "error.unsupported": "This needs a newer Music Assistant server.",

  "favorite.missing": "{name} has no favorite button",
  "favorite.added": "Added to favorites",

  "action.play": "Play now",
  "action.next": "Play next",
  "action.add": "Add to queue",
  "action.replace": "Replace queue",
  "action.radio": "Endless mix",
  "action.open": "Open",
  "action.close": "Close",
  "action.play_item": "Play {name}",
  "action.more": "More options for {name}",
  // Name of a non-track item in button names: "album Night Drive".
  "item.typed": "{type} {name}",
  "menu.label": "Options for {name}",

  "notify.next": "Plays next: {name}",
  "notify.add": "Added to queue: {name}",
  "notify.replace": "Queue replaced: {name}",
  "notify.radio": "Endless mix: {name}",

  "type.track": "Track",
  "type.album": "Album",
  "type.artist": "Artist",
  "type.playlist": "Playlist",
  "type.radio": "Radio",
  "type.podcast": "Podcast",
  "type.podcast_episode": "Episode",
  "type.audiobook": "Audiobook",
  "type.folder": "Folder",
  "type.genre": "Genre",
  "type.unknown": "Item",

  // Plural category names (filter chips, group headings, library categories).
  "types.all": "All",
  "types.tracks": "Tracks",
  "types.artists": "Artists",
  "types.albums": "Albums",
  "types.playlists": "Playlists",
  "types.radio": "Radio",
  "types.podcasts": "Podcasts",
  "types.audiobooks": "Audiobooks",

  "label.explicit": "Explicit",
  "label.no_players": "No Music Assistant speakers found",
};

const de: Translations<typeof en>["de"] = {
  "card.name": "Music Assistant (massha)",
  "card.description": "Minimalistische Music-Assistant-Karte über die Home-Assistant-Verbindung.",
  "tab.search": "Suche",
  "tab.library": "Mediathek",
  "tab.speakers": "Lautsprecher",
  "tab.favorites": "Favoriten",
  "tab.discover": "Entdecken",
  "tab.radio": "Radio",
  "tab.audiobooks": "Hörbücher",

  "guard.no_hass": "Keine Verbindung zu Home Assistant",
  "guard.no_player": "Kein Lautsprecher ausgewählt",
  "guard.missing": "{name} wurde nicht gefunden",
  "guard.unavailable": "{name} ist nicht verfügbar",
  "guard.unsupported": "{name} unterstützt das nicht",
  "error.service": "Fehlgeschlagen: {message}",
  "error.no_config_entry": "Music Assistant wurde nicht gefunden. Setze config_entry_id in der Karte.",
  "error.config_entry": "Diese Music-Assistant-Instanz (config_entry_id) gibt es in Home Assistant nicht.",
  "error.entry_not_loaded": "Music Assistant ist noch nicht bereit. Versuche es gleich noch einmal.",
  "error.no_queue": "Dieser Lautsprecher hat keine aktive Music-Assistant-Warteschlange.",
  "error.not_found": "Music Assistant hat das nicht gefunden.",
  "error.unavailable": "Der Lautsprecher ist nicht verfügbar.",
  "error.invalid": "Home Assistant hat die Anfrage abgelehnt.",
  "error.unauthorized": "Dein Benutzer darf das nicht.",
  "error.connection": "Die Verbindung zu Home Assistant ist unterbrochen.",
  "error.timeout": "Music Assistant hat nicht rechtzeitig geantwortet.",
  "error.unsupported": "Dafür braucht es einen neueren Music-Assistant-Server.",

  "favorite.missing": "{name} hat keinen Favoriten-Button",
  "favorite.added": "Zu Favoriten hinzugefügt",

  "action.play": "Jetzt abspielen",
  "action.next": "Als Nächstes abspielen",
  "action.add": "Anhängen",
  "action.replace": "Warteschlange ersetzen",
  "action.radio": "Endless Mix",
  "action.open": "Öffnen",
  "action.close": "Schließen",
  "action.play_item": "{name} abspielen",
  "action.more": "Weitere Optionen für {name}",
  "item.typed": "{type} {name}",
  "menu.label": "Optionen für {name}",

  "notify.next": "Als Nächstes: {name}",
  "notify.add": "Angehängt: {name}",
  "notify.replace": "Warteschlange ersetzt: {name}",
  "notify.radio": "Endless Mix: {name}",

  "type.track": "Titel",
  "type.album": "Album",
  "type.artist": "Künstler",
  "type.playlist": "Playlist",
  "type.radio": "Radio",
  "type.podcast": "Podcast",
  "type.podcast_episode": "Folge",
  "type.audiobook": "Hörbuch",
  "type.folder": "Ordner",
  "type.genre": "Genre",
  "type.unknown": "Eintrag",

  "types.all": "Alle",
  "types.tracks": "Titel",
  "types.artists": "Künstler",
  "types.albums": "Alben",
  "types.playlists": "Playlists",
  "types.radio": "Radio",
  "types.podcasts": "Podcasts",
  "types.audiobooks": "Hörbücher",

  "label.explicit": "Explizit",
  "label.no_players": "Keine Music-Assistant-Lautsprecher gefunden",
};

export const commonStrings: Translations<typeof en> = { en, de };
export const t = createLocalize(commonStrings);
export type CommonKey = keyof typeof en;

type LocaleSource = Pick<HomeAssistant, "locale" | "language"> | undefined;

/**
 * A media type name inside a sentence: German nouns keep their capital, English ones are
 * lowercased ("Filter playlists"). Works for singular `type.*` and plural `types.*` labels.
 */
export function inSentence(hass: LocaleSource, label: string): string {
  return languageOf(hass) === "de" ? label : label.toLocaleLowerCase("en");
}

/** Name of an item for button names: tracks by name, everything else with its type. */
export function itemName(hass: LocaleSource, item: Pick<MediaItem, "name" | "mediaType">): string {
  if (item.mediaType === "track") return item.name;
  return t(hass, "item.typed", { type: inSentence(hass, t(hass, `type.${item.mediaType}`)), name: item.name });
}
