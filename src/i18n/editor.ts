// Texts of the visual card editor (<massha-card-editor>): field labels, helper texts, the
// hint shown when Home Assistant's form is missing and the localized validation messages.

import { createLocalize, type Translations } from "./index.ts";

const en = {
  "label.entity": "Preferred speaker",
  "label.players": "Speakers",
  "label.layout": "Layout",
  "label.tabs": "Navigation",
  "label.default_tab": "Start view",
  "label.home_title": "Home link text",
  "label.home_path": "Home link target",
  "label.search_limit": "Search results per category",
  "label.advanced": "Advanced",
  "label.panel_height": "Card height",
  "label.config_entry_id": "Music Assistant instance",

  "helper.entity": "Selected when the card opens. Empty: a speaker that is playing, else the first available one.",
  "helper.players": "Offered in the card, in this order (drag to sort). Empty: all Music Assistant speakers.",
  "helper.layout":
    "Automatic: from {width} px card width navigation, content and queue side by side with the player bar below; narrower cards get the phone layout with a mini player and the navigation at the bottom.",
  "helper.tabs":
    "Entries of the navigation in this order (drag to sort). Radio and audiobooks appear only when Music Assistant has such media. Removing all shows all of them again.",
  "helper.default_tab": "Shown first. Now playing opens the full-screen player. Empty: the first entry.",
  "helper.home_title": "Text of the link back to Home Assistant at the top left. Empty: {title}.",
  "helper.home_path":
    "Where the link goes: a path such as / or /lovelace/0, or a full URL. Clear the field to hide the link (kiosk mode without sidebar: keep it).",
  "helper.search_limit": "1 to {max}. Empty: {default}.",
  "helper.advanced":
    "Rarely needed. The card finds Music Assistant through the devices of its speakers. Choose an instance here only if that fails, for example with several Music Assistant instances.",
  "helper.panel_height":
    "Height where the dashboard sets none (masonry view, sections with rows: auto), as a CSS length such as 800px or 80vh. Empty: the height follows the width (phone layout about twice as high as wide, wide layout 16:10), at most the window below the toolbar. Panel views and sections with a fixed number of rows set the height themselves.",
  "helper.config_entry_id": "Empty: detected automatically.",

  "layout.auto": "Automatic (by width)",
  "layout.phone": "Phone",
  "layout.wide": "Wide",

  "start.now_playing": "Now playing (full screen)",

  "form.unavailable": "The Home Assistant form could not be loaded. Edit this card in the code editor.",

  "error.object": "The card configuration must be an object.",
  "error.entity": "{field} must be a media_player entity, for example media_player.kitchen.",
  "error.players": "{field} must be a list of media_player entities.",
  "error.config_entry_id": "{field} must not be empty.",
  "error.tabs": "{field} needs at least one entry, each only once, from: {tabs}.",
  "error.default_tab": "{field} must be now_playing or one of the visible entries: {tabs}.",
  "error.search_limit": "{field} must be a whole number from 1 to {max}.",
  "error.layout": "{field} must be auto, phone or wide.",
  "error.home_title": "{field} must be a text of up to 200 characters.",
  "error.home_path": "{field} must be empty, a path starting with / (for example /lovelace/0) or a full http(s) URL.",
  "error.panel_height": "{field} must be a CSS length, for example 800px, 80vh or calc(100vh - 120px).",
  "error.field": "“{label}” ({key})",
};

const de: Translations<typeof en>["de"] = {
  "label.entity": "Bevorzugter Lautsprecher",
  "label.players": "Lautsprecher",
  "label.layout": "Darstellung",
  "label.tabs": "Navigation",
  "label.default_tab": "Startansicht",
  "label.home_title": "Text des Home-Links",
  "label.home_path": "Ziel des Home-Links",
  "label.search_limit": "Suchtreffer je Kategorie",
  "label.advanced": "Erweitert",
  "label.panel_height": "Kartenhöhe",
  "label.config_entry_id": "Music-Assistant-Instanz",

  "helper.entity": "Wird beim Öffnen der Karte gewählt. Leer: ein Lautsprecher, der gerade spielt, sonst der erste verfügbare.",
  "helper.players":
    "Diese Lautsprecher bietet die Karte an, in dieser Reihenfolge (zum Sortieren ziehen). Leer: alle Music-Assistant-Lautsprecher.",
  "helper.layout":
    "Automatisch: ab {width} px Kartenbreite Navigation, Inhalt und Warteschlange nebeneinander mit der Player-Leiste darunter; schmalere Karten zeigen den Handy-Aufbau mit Mini-Player und Navigation unten.",
  "helper.tabs":
    "Einträge der Navigation in dieser Reihenfolge (zum Sortieren ziehen). Radio und Hörbücher erscheinen nur, wenn Music Assistant solche Medien hat. Ohne Einträge erscheinen wieder alle.",
  "helper.default_tab": "Erscheint zuerst. „Läuft“ öffnet den Vollbild-Player. Leer: der erste Eintrag.",
  "helper.home_title": "Text des Links zurück zu Home Assistant oben links. Leer: {title}.",
  "helper.home_path":
    "Ziel des Links: ein Pfad wie / oder /lovelace/0 oder eine vollständige URL. Feld leeren blendet den Link aus (im Kiosk-Modus ohne Seitenleiste besser behalten).",
  "helper.search_limit": "1 bis {max}. Leer: {default}.",
  "helper.advanced":
    "Selten nötig. Die Karte findet Music Assistant über die Geräte ihrer Lautsprecher. Wähle hier nur dann eine Instanz, wenn das nicht klappt, etwa bei mehreren Music-Assistant-Instanzen.",
  "helper.panel_height":
    "Höhe, wo das Dashboard keine vorgibt (Masonry-Ansicht, Abschnitte mit rows: auto), als CSS-Länge wie 800px oder 80vh. Leer: Die Höhe folgt der Breite (Handy-Aufbau etwa doppelt so hoch wie breit, breit 16:10), höchstens das Fenster unter der Kopfleiste. Panel-Ansichten und Abschnitte mit fester Zeilenzahl geben die Höhe selbst vor.",
  "helper.config_entry_id": "Leer: wird automatisch erkannt.",

  "layout.auto": "Automatisch (nach Breite)",
  "layout.phone": "Handy",
  "layout.wide": "Breit",

  "start.now_playing": "Läuft (Vollbild-Player)",

  "form.unavailable": "Das Formular von Home Assistant ließ sich nicht laden. Bearbeite die Karte im Code-Editor.",

  "error.object": "Die Kartenkonfiguration muss ein Objekt sein.",
  "error.entity": "{field} muss eine media_player-Entität sein, zum Beispiel media_player.kitchen.",
  "error.players": "{field} muss eine Liste von media_player-Entitäten sein.",
  "error.config_entry_id": "{field} darf nicht leer sein.",
  "error.tabs": "{field} braucht mindestens einen Eintrag, jeden nur einmal, aus: {tabs}.",
  "error.default_tab": "{field} muss now_playing oder einer der sichtbaren Einträge sein: {tabs}.",
  "error.search_limit": "{field} muss eine ganze Zahl von 1 bis {max} sein.",
  "error.layout": "{field} muss auto, phone oder wide sein.",
  "error.home_title": "{field} muss ein Text mit höchstens 200 Zeichen sein.",
  "error.home_path": "{field} muss leer sein, ein Pfad mit / am Anfang (zum Beispiel /lovelace/0) oder eine vollständige http(s)-URL.",
  "error.panel_height": "{field} muss eine CSS-Länge sein, zum Beispiel 800px, 80vh oder calc(100vh - 120px).",
  "error.field": "„{label}“ ({key})",
};

export const editorStrings: Translations<typeof en> = { en, de };
export const t = createLocalize(editorStrings);
