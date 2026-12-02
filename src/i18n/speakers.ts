// English and German labels for the speakers view.

import { createLocalize, type Translations } from "./index.ts";

const en = {
  "list.label": "Music Assistant speakers",
  loading: "Loading speakers…",
  "empty.text": "Check the Music Assistant integration or the speakers list of the card.",

  "status.playing": "Playing",
  "status.paused": "Paused",
  "status.buffering": "Loading",
  "status.idle": "Ready",
  "status.off": "Off",
  "status.unavailable": "Unavailable",

  select: "Select {name}",
  "group.badge": "Group",
  "group.members": "Members: {names}",
  "sync.with": "Playing together with: {names}",
  "sync.unsupported": "{name} cannot group speakers.",

  // Toggle names start with the visible label (label in name); the state is aria-pressed.
  join: "Play along",
  "join.label": "Play along: {name}",
  transfer: "Transfer",
  "transfer.label": "Transfer to {name}",
  "transfer.done": "Now playing on {name}",

  volume: "Volume of {name}",
  "volume.value": "{value}%",
  mute: "Mute {name}",
  "power.on": "Turn on {name}",
  "power.off": "Turn off {name}",
};

const de: Translations<typeof en>["de"] = {
  "list.label": "Music-Assistant-Lautsprecher",
  loading: "Lautsprecher werden geladen …",
  "empty.text": "Prüfe die Music-Assistant-Integration oder die Lautsprecher-Liste der Karte.",

  "status.playing": "Spielt",
  "status.paused": "Pausiert",
  "status.buffering": "Lädt",
  "status.idle": "Bereit",
  "status.off": "Aus",
  "status.unavailable": "Nicht verfügbar",

  select: "{name} auswählen",
  "group.badge": "Gruppe",
  "group.members": "Mitglieder: {names}",
  "sync.with": "Spielt zusammen mit: {names}",
  "sync.unsupported": "{name} kann keine Lautsprecher gruppieren.",

  join: "Mitspielen",
  "join.label": "Mitspielen: {name}",
  transfer: "Übertragen",
  "transfer.label": "Übertragen nach {name}",
  "transfer.done": "Wiedergabe läuft jetzt auf {name}",

  volume: "Lautstärke {name}",
  "volume.value": "{value} %",
  mute: "{name} stummschalten",
  "power.on": "{name} einschalten",
  "power.off": "{name} ausschalten",
};

const strings: Translations<typeof en> = { en, de };
export const t = createLocalize(strings);
