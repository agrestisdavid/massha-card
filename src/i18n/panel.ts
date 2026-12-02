// English and German labels for panel navigation and sheets.

import { createLocalize, type Translations } from "./index.ts";

const en = {
  "nav.label": "Sections",
  "nav.discover": "Discover",
  "nav.search": "Search",
  "nav.library": "Library",
  "nav.favorites": "Favorites",
  "nav.radio": "Radio",
  "nav.audiobooks": "Audiobooks",
  "nav.more": "More",
  "nav.more_current": "More, current: {name}",

  "more.title": "More",
  "more.close": "Close more",

  "queue.title": "Queue",

  "speakers.title": "Speakers",
  "speakers.close": "Close speakers",
};

const de: Translations<typeof en>["de"] = {
  "nav.label": "Bereiche",
  "nav.discover": "Entdecken",
  "nav.search": "Suche",
  "nav.library": "Mediathek",
  "nav.favorites": "Favoriten",
  "nav.radio": "Radio",
  "nav.audiobooks": "Hörbücher",
  "nav.more": "Mehr",
  "nav.more_current": "Mehr, aktuell: {name}",

  "more.title": "Mehr",
  "more.close": "Mehr schließen",

  "queue.title": "Warteschlange",

  "speakers.title": "Lautsprecher",
  "speakers.close": "Lautsprecher schließen",
};

const panelStrings: Translations<typeof en> = { en, de };
export const t = createLocalize(panelStrings);
