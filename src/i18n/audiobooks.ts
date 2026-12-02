// English and German labels for the audiobooks view.

import { createLocalize, type Translations } from "./index.ts";

const en = {
  title: "Audiobooks",
  refresh: "Refresh audiobooks",
  loading: "Loading audiobooks",
  "row.continue": "Continue listening",
  "row.all": "All audiobooks",
  "count.one": "1 audiobook",
  "count.other": "{count} audiobooks",
  "status.partial": "Some audiobooks could not be loaded",
  "empty.title": "No audiobooks in your library yet",
  "empty.text": "Audiobooks you add to your library in Music Assistant appear here. The search finds audiobooks of your providers.",
  "error.title": "Audiobooks could not be loaded",
};

const de: Translations<typeof en>["de"] = {
  title: "Hörbücher",
  refresh: "Hörbücher aktualisieren",
  loading: "Hörbücher werden geladen",
  "row.continue": "Weiterhören",
  "row.all": "Alle Hörbücher",
  "count.one": "1 Hörbuch",
  "count.other": "{count} Hörbücher",
  "status.partial": "Einige Hörbücher konnten nicht geladen werden",
  "empty.title": "Noch keine Hörbücher in der Mediathek",
  "empty.text": "Hörbücher, die du in Music Assistant zur Mediathek hinzufügst, erscheinen hier. Die Suche findet Hörbücher deiner Anbieter.",
  "error.title": "Hörbücher konnten nicht geladen werden",
};

const strings: Translations<typeof en> = { en, de };
export const t = createLocalize(strings);
