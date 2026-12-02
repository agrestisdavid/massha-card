// English and German labels for the search view.

import { createLocalize, type Translations } from "./index.ts";

const en = {
  "field.label": "Search Music Assistant",
  "field.placeholder": "Tracks, artists, albums …",
  "field.clear": "Clear search",

  "filters.label": "Filter results",
  "library_only": "Library only",

  "show_all": "Show all",
  "show_all.label": "Show all: {type}",
  "load_more": "Load more",
  "loading_more": "Loading…",

  "idle.title": "Search music",
  "idle.text": "Tracks, artists, albums, playlists, radio, podcasts and audiobooks.",
  "idle.min_chars": "Type at least 2 characters.",
  "recent.title": "Recent searches",
  "recent.search": "Search for {query}",

  "no_results.title": "No results for “{query}”",
  "no_results.text": "Try a different spelling or another filter.",
  "no_results.library_text": "Only your library was searched.",
  "no_results.search_everywhere": "Search everywhere",
  "no_results.all_categories": "Search all categories",

  "error.title": "Search failed",
  "error.retry": "Try again",
  "error.no_config_entry.title": "Music Assistant not found",
  "error.no_config_entry.text":
    "The card cannot find the Music Assistant integration. Add config_entry_id to the card configuration.",

  "status.results": "{count} results",
  "status.one_result": "1 result",
  "status.groups": "Results in {count} categories",
  "status.no_results": "No results",
};

const de: Translations<typeof en>["de"] = {
  "field.label": "Music Assistant durchsuchen",
  "field.placeholder": "Titel, Künstler, Alben …",
  "field.clear": "Suche leeren",

  "filters.label": "Ergebnisse filtern",
  "library_only": "Nur Mediathek",

  "show_all": "Alle anzeigen",
  "show_all.label": "Alle anzeigen: {type}",
  "load_more": "Mehr laden",
  "loading_more": "Lädt …",

  "idle.title": "Musik suchen",
  "idle.text": "Titel, Künstler, Alben, Playlists, Radio, Podcasts und Hörbücher.",
  "idle.min_chars": "Mindestens 2 Zeichen eingeben.",
  "recent.title": "Zuletzt gesucht",
  "recent.search": "Nach {query} suchen",

  "no_results.title": "Keine Treffer für „{query}“",
  "no_results.text": "Versuche eine andere Schreibweise oder einen anderen Filter.",
  "no_results.library_text": "Es wurde nur in der Mediathek gesucht.",
  "no_results.search_everywhere": "Überall suchen",
  "no_results.all_categories": "In allen Kategorien suchen",

  "error.title": "Suche fehlgeschlagen",
  "error.retry": "Erneut versuchen",
  "error.no_config_entry.title": "Music Assistant nicht gefunden",
  "error.no_config_entry.text":
    "Die Karte findet die Music-Assistant-Integration nicht. Trage config_entry_id in der Kartenkonfiguration ein.",

  "status.results": "{count} Treffer",
  "status.one_result": "1 Treffer",
  "status.groups": "Treffer in {count} Kategorien",
  "status.no_results": "Keine Treffer",
};

const strings: Translations<typeof en> = { en, de };
export const t = createLocalize(strings);
