// Checks player discovery, registry-derived names, configuration entries and favorite buttons.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  defaultPlayer,
  findFavoriteButton,
  getPlayers,
  isMaEntity,
  isMaSpeaker,
  isPlayerAvailable,
  playerName,
  resolveConfigEntryId,
} from "../../src/core/players.ts";
import type { DeviceRegistryEntry } from "../../src/types.ts";
import { CONFIG_ENTRY_ID, fakeHass, withState } from "../helpers/fixtures.ts";

describe("players: discovery", () => {
  const hass = fakeHass();

  it("finds MA speakers via registry platform, sorted by name", () => {
    assert.deepEqual(getPlayers(hass), [
      "media_player.bedroom",
      "media_player.everywhere",
      "media_player.kitchen",
      "media_player.living_room",
      "media_player.office",
      "media_player.patio",
      "media_player.studio",
    ]);
  });

  it("keeps unavailable MA players (registry) and drops tv, non-MA and hidden", () => {
    assert.equal(isMaSpeaker(hass, "media_player.bedroom"), true);
    assert.equal(isMaSpeaker(hass, "media_player.hall_display"), false);
    assert.equal(isMaSpeaker(hass, "media_player.tv"), false);
    assert.equal(isMaSpeaker(hass, "media_player.downstairs"), false);
    assert.equal(isMaSpeaker(hass, "media_player.garage"), false);
    assert.equal(isMaSpeaker(hass, "media_player.garage", true), true);
    assert.equal(isMaSpeaker(hass, "button.kitchen_favorite_current_song"), false);
  });

  it("detects MA players by attribute when there is no registry entry", () => {
    const base = fakeHass();
    const states = {
      ...base.states,
      "media_player.web_player": {
        ...base.states["media_player.kitchen"]!,
        entity_id: "media_player.web_player",
        attributes: { ...base.states["media_player.kitchen"]!.attributes, friendly_name: "Web Player" },
      },
    };
    const h = fakeHass({ states });
    assert.ok(getPlayers(h).includes("media_player.web_player"));
  });

  it("uses a configured list as-is (order kept, hidden included, duplicates removed)", () => {
    assert.deepEqual(getPlayers(hass, ["media_player.garage", "media_player.kitchen", "media_player.garage"]), [
      "media_player.garage",
      "media_player.kitchen",
    ]);
  });

  it("caches the scan for the same states/entities objects", () => {
    assert.equal(getPlayers(hass), getPlayers(hass));
  });

  it("sorts again when only a device name or sorting language changes", () => {
    const a = "media_player.a", z = "media_player.z";
    const source = {
      ...hass,
      states: {},
      entities: {
        [a]: { entity_id: a, device_id: "a", platform: "music_assistant" },
        [z]: { entity_id: z, device_id: "z", platform: "music_assistant" },
      },
      devices: {
        a: { id: "a", config_entries: [], name: "Ångström" },
        z: { id: "z", config_entries: [], name: "Zulu" },
      },
      locale: { language: "en" },
    };
    assert.deepEqual(getPlayers(source), [a, z]);
    assert.deepEqual(getPlayers({ ...source, locale: { language: "sv" } }), [z, a]);
    assert.deepEqual(getPlayers({ ...source, devices: { ...source.devices, a: { ...source.devices.a, name: "Zzz" } } }), [z, a]);
  });

  const idleSpeaker = (entity_id: string, friendly_name: string) => ({
    ...hass.states["media_player.living_room"]!, entity_id, state: "idle",
    attributes: { friendly_name, mass_player_type: "player" },
  });

  it("keeps Unicode collation extensions for discovery and the default speaker", () => {
    const a = "media_player.a", b = "media_player.b";
    const source = {
      ...hass,
      entities: {},
      states: { [a]: idleSpeaker(a, "Ähre"), [b]: idleSpeaker(b, "Affen") },
      locale: { language: "de-DE" },
    };
    const standard = getPlayers(source);
    assert.deepEqual(standard, [b, a]);
    assert.equal(defaultPlayer(source, standard), b);

    const phonebook = { ...source, locale: { language: "de-DE-u-co-phonebk" } };
    const sorted = getPlayers(phonebook);
    assert.deepEqual(sorted, [a, b]);
    assert.equal(defaultPlayer(phonebook, sorted), a);
    assert.equal(getPlayers({ ...source, locale: { language: "DE-de-u-co-phonebk" } }), sorted);
  });

  it("falls back to the catalog language for an invalid collation tag", () => {
    const a = "media_player.a", z = "media_player.z";
    const source = {
      ...hass,
      entities: {},
      states: { [a]: idleSpeaker(a, "Ångström"), [z]: idleSpeaker(z, "Zulu") },
      locale: { language: "sv_SE" },
    };
    const sorted = getPlayers(source);
    assert.deepEqual(sorted, [z, a]);
    assert.equal(defaultPlayer(source, sorted), z);
    assert.equal(getPlayers({ ...source, locale: { language: "sv" } }), sorted);
  });

  it("works without hass", () => {
    assert.deepEqual(getPlayers(undefined), []);
    assert.deepEqual(getPlayers(undefined, ["media_player.a"]), ["media_player.a"]);
  });
});

describe("players: names and availability", () => {
  const hass = fakeHass();
  it("playerName prefers friendly_name, then registry, then device name", () => {
    assert.equal(playerName(hass, "media_player.living_room"), "Living Room");
    const states = { ...hass.states };
    delete states["media_player.kitchen"];
    assert.equal(playerName(fakeHass({ states }), "media_player.kitchen"), "Kitchen");
    assert.equal(playerName(hass, "media_player.unknown"), "media_player.unknown");
    assert.equal(playerName(undefined, "media_player.x"), "media_player.x");
  });

  it("isPlayerAvailable", () => {
    assert.equal(isPlayerAvailable(hass, "media_player.kitchen"), true);
    assert.equal(isPlayerAvailable(hass, "media_player.bedroom"), false);
    assert.equal(isPlayerAvailable(hass, undefined), false);
  });
});

describe("players: default player", () => {
  const hass = fakeHass();
  const players = getPlayers(hass);

  it("prefers the configured entity", () => {
    assert.equal(defaultPlayer(hass, players, "media_player.office"), "media_player.office");
  });

  it("falls back to the first playing player", () => {
    assert.equal(defaultPlayer(hass, players), "media_player.living_room");
    assert.equal(defaultPlayer(hass, players, "media_player.not_there"), "media_player.living_room");
  });

  it("then the first available player, then the first one", () => {
    const paused = fakeHass({ states: withState(hass.states, "media_player.living_room", "paused") });
    assert.equal(defaultPlayer(paused, players), "media_player.everywhere");
    assert.equal(defaultPlayer(hass, ["media_player.bedroom"]), "media_player.bedroom");
    assert.equal(defaultPlayer(hass, []), undefined);
  });
});

describe("players: config entry id without admin rights", () => {
  const hass = fakeHass();

  it("configured value wins", () => {
    assert.equal(resolveConfigEntryId(hass, getPlayers(hass), "01CONFIGURED"), "01CONFIGURED");
  });

  it("takes the entry shared by all player devices", () => {
    assert.equal(resolveConfigEntryId(hass, getPlayers(hass)), CONFIG_ENTRY_ID);
  });

  it("single player on a merged device: the MA entry, not the foreign primary one", () => {
    // The kitchen device belongs to two integrations and its primary entry is the other one.
    assert.equal(hass.devices["dev_kitchen"]!.primary_config_entry, "01JDEMOCAST00000000000000B");
    assert.equal(resolveConfigEntryId(hass, ["media_player.kitchen", "media_player.office"]), CONFIG_ENTRY_ID);
    assert.equal(resolveConfigEntryId(hass, ["media_player.kitchen"]), CONFIG_ENTRY_ID);
  });

  it("merged device: an entry on all MA devices beats a kiosk entry on one; ties are not guessed", () => {
    const merged = (extra: Record<string, DeviceRegistryEntry>) => ({ ...fakeHass(), devices: { ...fakeHass().devices, ...extra } });
    const kiosk = "01JDEMOKIOSK0000000000000E";
    const h = merged({ dev_office: { ...hass.devices["dev_office"]!, config_entries: [kiosk, CONFIG_ENTRY_ID], primary_config_entry: kiosk } });
    assert.equal(resolveConfigEntryId(h, ["media_player.office"]), CONFIG_ENTRY_ID);

    // Every MA device merged with the same integration: decided by devices of that integration
    // without MA entities ...
    const sonos = "01JDEMOSONOS0000000000000F";
    const all: Record<string, DeviceRegistryEntry> = {};
    for (const [id, d] of Object.entries(hass.devices)) {
      if (d.config_entries.includes(CONFIG_ENTRY_ID)) all[id] = { ...d, config_entries: [sonos, CONFIG_ENTRY_ID], primary_config_entry: sonos };
    }
    const sub = { dev_sub: { id: "dev_sub", name: "Sub", config_entries: [sonos], primary_config_entry: sonos } as DeviceRegistryEntry };
    assert.equal(resolveConfigEntryId(merged({ ...all, ...sub }), ["media_player.office"]), CONFIG_ENTRY_ID);
    // ... and left undefined when nothing tells them apart (no foreign primary entry is guessed).
    assert.equal(resolveConfigEntryId(merged(all), ["media_player.office"]), undefined);
    assert.equal(resolveConfigEntryId(merged(all), ["media_player.office"], "01CONFIGURED"), "01CONFIGURED");
  });

  it("players of two MA instances: the MA entry of the first player device", () => {
    const other = "01JDEMOSECONDMA00000000000G";
    const h = { ...fakeHass(), devices: { ...fakeHass().devices, dev_office: { ...hass.devices["dev_office"]!, config_entries: [other], primary_config_entry: other } } };
    assert.equal(resolveConfigEntryId(h, ["media_player.office", "media_player.living_room"]), other);
    assert.equal(resolveConfigEntryId(h, ["media_player.living_room", "media_player.office"]), CONFIG_ENTRY_ID);
  });

  it("undefined without devices", () => {
    assert.equal(resolveConfigEntryId(hass, ["media_player.downstairs"]), undefined);
    assert.equal(resolveConfigEntryId(undefined, ["media_player.kitchen"]), undefined);
  });
});

describe("players: MA entities", () => {
  it("registry platform decides; without a registry entry the MA attribute", () => {
    const hass = fakeHass();
    assert.equal(isMaEntity(hass, "media_player.kitchen"), true);
    assert.equal(isMaEntity(hass, "media_player.bedroom"), true, "unavailable, registry only");
    assert.equal(isMaEntity(hass, "media_player.tv"), false);
    assert.equal(isMaEntity(hass, "media_player.downstairs"), false);
    const noRegistry = { ...hass, entities: {} };
    assert.equal(isMaEntity(noRegistry, "media_player.kitchen"), true);
    assert.equal(isMaEntity(noRegistry, "media_player.tv"), false);
    assert.equal(isMaEntity(undefined, "media_player.kitchen"), false);
    assert.equal(isMaEntity(hass, undefined), false);
  });
});

describe("players: favorite button", () => {
  const hass = fakeHass();
  it("finds the MA button on the same device by translation_key", () => {
    assert.equal(findFavoriteButton(hass, "media_player.living_room"), "button.living_room_favorite_current_song");
    assert.equal(findFavoriteButton(hass, "media_player.kitchen"), "button.kitchen_favorite_current_song");
  });

  it("returns undefined when the device has none", () => {
    assert.equal(findFavoriteButton(hass, "media_player.everywhere"), undefined);
    assert.equal(findFavoriteButton(hass, "media_player.tv"), undefined);
    assert.equal(findFavoriteButton(hass, undefined), undefined);
  });

  it("never presses a MA button with another or no translation_key, even the only one", () => {
    const h = fakeHass();
    const entities = { ...h.entities };
    entities["button.office_favorite_current_song"] = { ...entities["button.office_favorite_current_song"]!, translation_key: "restart" };
    h.entities = entities;
    assert.equal(findFavoriteButton(h, "media_player.office"), undefined);
    const { translation_key: _key, ...bare } = entities["button.office_favorite_current_song"]!;
    h.entities = { ...entities, "button.office_favorite_current_song": bare };
    assert.equal(findFavoriteButton(h, "media_player.office"), undefined);
  });
});
