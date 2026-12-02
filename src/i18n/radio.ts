// English and German labels for the radio view.

import { createLocalize, type Translations } from "./index.ts";

const en = {
  title: "Radio",
  refresh: "Refresh radio",
  loading: "Loading radio stations",
  "row.mine": "My stations",
  "row.suggestions": "Suggestions",
  "mine.empty": "Stations you add to your library in Music Assistant appear here.",
  "search.label": "Find stations",
  "search.placeholder": "Find stations",
  "search.clear": "Clear search",
  "search.results": "Stations for “{query}”",
  "search.loading": "Searching stations",
  "search.empty": "No stations found for “{query}”.",
  "search.error": "The search failed.",
  "search.count.one": "1 station found",
  "search.count.other": "{count} stations found",
  "count.one": "1 station",
  "count.other": "{count} stations",
  "status.partial": "Some stations could not be loaded",
  "empty.title": "No radio stations yet",
  "empty.text": "Search for a station above. Stations you add to your library in Music Assistant appear here.",
  "error.title": "Radio stations could not be loaded",
};

const de: Translations<typeof en>["de"] = {
  title: "Radio",
  refresh: "Radio aktualisieren",
  loading: "Radiosender werden geladen",
  "row.mine": "Meine Sender",
  "row.suggestions": "Vorschläge",
  "mine.empty": "Sender, die du in Music Assistant zur Mediathek hinzufügst, erscheinen hier.",
  "search.label": "Sender finden",
  "search.placeholder": "Sender finden",
  "search.clear": "Suche leeren",
  "search.results": "Sender für „{query}“",
  "search.loading": "Sender werden gesucht",
  "search.empty": "Keine Sender für „{query}“ gefunden.",
  "search.error": "Die Suche ist fehlgeschlagen.",
  "search.count.one": "1 Sender gefunden",
  "search.count.other": "{count} Sender gefunden",
  "count.one": "1 Sender",
  "count.other": "{count} Sender",
  "status.partial": "Einige Sender konnten nicht geladen werden",
  "empty.title": "Noch keine Radiosender",
  "empty.text": "Such oben nach einem Sender. Sender, die du in Music Assistant zur Mediathek hinzufügst, erscheinen hier.",
  "error.title": "Radiosender konnten nicht geladen werden",
};

const strings: Translations<typeof en> = { en, de };
export const t = createLocalize(strings);
