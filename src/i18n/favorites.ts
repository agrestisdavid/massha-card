// English and German labels for the favorites view.

import { createLocalize, type Translations } from "./index.ts";

const en = {
  title: "Favorites",
  refresh: "Refresh favorites",
  show_all: "Show all",
  "show_all.label": "Show all: {type}",
  loading: "Loading favorites",
  "count.one": "1 favorite",
  "count.other": "{count} favorites",
  "status.partial": "Some favorites could not be loaded",
  "empty.title": "No favorites yet",
  "empty.text":
    "In Music Assistant, tap the heart on tracks, albums, artists, playlists or radio stations. The heart in the playback bar below adds the current track.",
  "error.title": "Favorites could not be loaded",
  "error.group": "Could not load.",
  retry: "Try again",
  "retry.group": "Try again: {type}",
};

const de: Translations<typeof en>["de"] = {
  title: "Favoriten",
  refresh: "Favoriten aktualisieren",
  show_all: "Alle anzeigen",
  "show_all.label": "Alle anzeigen: {type}",
  loading: "Favoriten werden geladen",
  "count.one": "1 Favorit",
  "count.other": "{count} Favoriten",
  "status.partial": "Einige Favoriten konnten nicht geladen werden",
  "empty.title": "Noch keine Favoriten",
  "empty.text":
    "Tippe in Music Assistant bei Titeln, Alben, Künstlern, Playlists oder Radiosendern auf das Herz. Den laufenden Titel merkst du mit dem Herz in der Wiedergabeleiste unten.",
  "error.title": "Favoriten konnten nicht geladen werden",
  "error.group": "Laden fehlgeschlagen.",
  retry: "Erneut versuchen",
  "retry.group": "Erneut versuchen: {type}",
};

const strings: Translations<typeof en> = { en, de };
export const t = createLocalize(strings);
