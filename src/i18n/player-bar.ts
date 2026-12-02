// English and German labels for the player bar and phone mini player.

import { createLocalize, type Translations } from "./index.ts";

const en = {
  label: "Playback",
  "open.label": "{title} – open full-screen player",
  "none.title": "No speaker selected",
  "none.text": "Choose a speaker on the right.",
  "unavailable.title": "{name} is unavailable",
  "unavailable.text": "Choose another speaker on the right.",
  "off.title": "{name} is off",
  "empty.title": "Nothing playing",
  "empty.text": "Find music and play it on {name}.",
  "volume.open": "Volume, {value}",
  "volume.muted": "muted",
};

const de: Translations<typeof en>["de"] = {
  label: "Wiedergabe",
  "open.label": "{title} – Vollbild-Player öffnen",
  "none.title": "Kein Lautsprecher ausgewählt",
  "none.text": "Wähle rechts einen Lautsprecher.",
  "unavailable.title": "{name} ist nicht verfügbar",
  "unavailable.text": "Wähle rechts einen anderen Lautsprecher.",
  "off.title": "{name} ist aus",
  "empty.title": "Nichts läuft",
  "empty.text": "Suche Musik und spiele sie auf {name} ab.",
  "volume.open": "Lautstärke, {value}",
  "volume.muted": "stumm",
};

export const strings: Translations<typeof en> = { en, de };
export const t = createLocalize(strings);
