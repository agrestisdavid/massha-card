// English and German labels for the full-card player and shared transport controls.

import { createLocalize, type Translations } from "./index.ts";

const en = {
  // Dialog and head
  dialog: "Now playing on {name}",
  "dialog.none": "Now playing",
  heading: "Now playing",
  close: "Close full-screen player",
  position: "Track {index} of {count}",
  // Phone: the cover swaps with the queue
  queue: "Queue",
  // States
  "no_player.title": "No speaker selected",
  "no_player.text": "Choose a speaker with the speaker button.",
  "unavailable.title": "{name} is unavailable",
  "unavailable.text": "Choose another speaker with the speaker button.",
  "off.title": "{name} is off",
  "idle.title": "Nothing playing",
  "idle.text": "Find music and play it on {name}.",
  "idle.search": "Open search",
  ready: "Ready",
  turn_on: "Turn on",
  // Transport (shared with the player bar)
  previous: "Previous track",
  play: "Play",
  pause: "Pause",
  next: "Next track",
  shuffle: "Shuffle",
  "repeat.off": "Repeat: off",
  "repeat.all": "Repeat: all",
  "repeat.one": "Repeat: one track",
  favorite: "Add to favorites",
  "favorite.done": "Already a favorite",
  seek: "Playback position",
  progress: "{position} of {duration}",
  volume: "Volume",
  "volume.value": "{value}%",
  mute: "Mute",
  speakers: "Choose speaker, current: {name}",
  "speakers.none": "Choose speaker",
};

const de: Translations<typeof en>["de"] = {
  dialog: "Läuft auf {name}",
  "dialog.none": "Läuft",
  heading: "Läuft",
  close: "Vollbild-Player schließen",
  position: "Titel {index} von {count}",
  queue: "Warteschlange",
  "no_player.title": "Kein Lautsprecher ausgewählt",
  "no_player.text": "Wähle über den Lautsprecher-Knopf einen Lautsprecher.",
  "unavailable.title": "{name} ist nicht verfügbar",
  "unavailable.text": "Wähle über den Lautsprecher-Knopf einen anderen Lautsprecher.",
  "off.title": "{name} ist aus",
  "idle.title": "Nichts läuft",
  "idle.text": "Suche Musik und spiele sie auf {name} ab.",
  "idle.search": "Zur Suche",
  ready: "Bereit",
  turn_on: "Einschalten",
  previous: "Vorheriger Titel",
  play: "Abspielen",
  pause: "Pausieren",
  next: "Nächster Titel",
  shuffle: "Zufallswiedergabe",
  "repeat.off": "Wiederholen: aus",
  "repeat.all": "Wiederholen: alle",
  "repeat.one": "Wiederholen: einen Titel",
  favorite: "Zu Favoriten hinzufügen",
  "favorite.done": "Bereits Favorit",
  seek: "Wiedergabeposition",
  progress: "{position} von {duration}",
  volume: "Lautstärke",
  "volume.value": "{value} %",
  mute: "Stummschalten",
  speakers: "Lautsprecher wählen, aktuell: {name}",
  "speakers.none": "Lautsprecher wählen",
};

export const strings: Translations<typeof en> = { en, de };
export const t = createLocalize(strings);
