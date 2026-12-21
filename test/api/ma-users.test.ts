// Checks the `ma_users` mapping: the username on the calls that accept it, and the household
// fallback when the Music Assistant server does not know the mapped user.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MaApi } from "../../src/api/ma.ts";
import type { NotifyLevel } from "../../src/types.ts";
import { CONFIG_ENTRY_ID, fakeHass, fixture, type FakeHass, type ServiceCall } from "../helpers/fixtures.ts";

const MAPPED_USER = "mapped-user";

/** HA's rejection for an unknown MA username (integration: ServiceValidationError invalid_username). */
const userNotFound = (username: string) => ({
  code: "service_validation_error",
  message: `Validation error: The username ${username} does not exist on the Music Assistant server.`,
  translation_key: "invalid_username",
  translation_domain: "music_assistant",
  translation_placeholders: { username },
});

function setup(hass: FakeHass, maUsername?: () => string | undefined) {
  const notes: { text: string; level?: NotifyLevel }[] = [];
  const api = new MaApi({
    hass: () => hass,
    configEntryId: () => CONFIG_ENTRY_ID,
    maUsername,
    notify: (text, level) => notes.push({ text, level }),
  });
  return { api, notes };
}

const maCalls = (hass: FakeHass): ServiceCall[] => hass.calls.filter((c) => c.domain === "music_assistant");

describe("the mapped user rides the calls", () => {
  it("search, get_library and play_media carry the username", async () => {
    const hass = fakeHass({
      responses: {
        "music_assistant.search": fixture("ma/search.json"),
        "music_assistant.get_library": fixture("ma/library-album.json"),
      },
    });
    const { api, notes } = setup(hass, () => MAPPED_USER);
    await api.search({ query: "night" });
    await api.getLibrary({ mediaType: "album" });
    await api.playMedia("media_player.kitchen", "apple_music://track/1");
    assert.deepEqual(notes, []);
    const mapped = maCalls(hass).filter((c) => c.data && "username" in c.data);
    assert.deepEqual(mapped.map((c) => c.service).sort(), ["get_library", "play_media", "search"]);
    for (const call of mapped) assert.equal(call.data!.username, MAPPED_USER);
  });

  it("without a mapping or match the calls carry no username (as before)", async () => {
    const responses = {
      "music_assistant.search": fixture("ma/search.json"),
      "music_assistant.get_library": fixture("ma/library-album.json"),
    };
    const plain = fakeHass({ responses });
    const { api } = setup(plain);
    await api.search({ query: "night" });
    await api.getLibrary({ mediaType: "album" });
    await api.playMedia("media_player.kitchen", "apple_music://track/1");
    for (const call of maCalls(plain)) assert.equal("username" in call.data!, false);

    const none = fakeHass({ responses });
    const other = setup(none, () => undefined);
    await other.api.search({ query: "night" });
    for (const call of maCalls(none)) assert.equal("username" in call.data!, false);
  });
});

describe("user-not-found fallback: reads", () => {
  it("get_library retries without the username and shows that library, no error", async () => {
    const hass = fakeHass({
      responses: {
        "music_assistant.get_library": (call: ServiceCall) => {
          if (call.data?.username !== undefined) throw userNotFound(String(call.data.username));
          return fixture("ma/library-album.json");
        },
      },
    });
    const { api, notes } = setup(hass, () => MAPPED_USER);
    const page = await api.getLibrary({ mediaType: "album" });
    assert.equal(page.items.length, 3);
    assert.equal(hass.calls.length, 2);
    assert.equal(hass.calls[0]!.data?.username, MAPPED_USER);
    assert.equal("username" in hass.calls[1]!.data!, false);
    // The mapping never reaches the user-visible errors.
    assert.deepEqual(notes, []);
  });

  it("search falls back the same way", async () => {
    const hass = fakeHass({
      responses: {
        "music_assistant.search": (call: ServiceCall) => {
          if (call.data?.username !== undefined) throw userNotFound(String(call.data.username));
          return fixture("ma/search.json");
        },
      },
    });
    const { api, notes } = setup(hass, () => MAPPED_USER);
    const result = await api.search({ query: "night" });
    assert.equal(result.tracks[0]!.mediaType, "track");
    assert.equal(hass.calls.length, 2);
    assert.equal(hass.calls[0]!.data?.username, MAPPED_USER);
    assert.equal("username" in hass.calls[1]!.data!, false);
    assert.deepEqual(notes, []);
  });

  it("an older HA without the translation key: the message match still falls back", async () => {
    const hass = fakeHass({
      responses: {
        "music_assistant.get_library": (call: ServiceCall) => {
          if (call.data?.username !== undefined) {
            throw {
              code: "service_validation_error",
              message: "Validation error: The username mapped-user does not exist on the Music Assistant server.",
            };
          }
          return fixture("ma/library-album.json");
        },
      },
    });
    const { api, notes } = setup(hass, () => MAPPED_USER);
    const page = await api.getLibrary({ mediaType: "album" });
    assert.equal(page.items.length, 3);
    assert.equal(hass.calls.length, 2);
    assert.deepEqual(notes, []);
  });

  it("an error that is not about the username is not retried", async () => {
    const hass = fakeHass({
      responses: {
        "music_assistant.get_library": () => {
          throw { code: "service_validation_error", message: "Validation error: bad media type", translation_key: "invalid_media_type" };
        },
      },
    });
    const { api } = setup(hass, () => MAPPED_USER);
    await assert.rejects(api.getLibrary({ mediaType: "album" }));
    assert.equal(hass.calls.length, 1, "only the first call happened");
  });
});

describe("user-not-found fallback: playback", () => {
  it("play_media retries without the username, succeeds, and shows no error hint", async () => {
    const hass = fakeHass({
      responses: {
        "music_assistant.play_media": (call: ServiceCall) => {
          if (call.data?.username !== undefined) throw userNotFound(String(call.data.username));
          return undefined;
        },
      },
    });
    const { api, notes } = setup(hass, () => MAPPED_USER);
    assert.equal(await api.playMedia("media_player.kitchen", "apple_music://track/1"), true);
    assert.equal(hass.calls.length, 2);
    assert.equal(hass.calls[0]!.data?.username, MAPPED_USER);
    assert.equal("username" in hass.calls[1]!.data!, false);
    assert.deepEqual(notes, []);
  });

  it("when the household attempt fails too, the error is reported once without the username", async () => {
    const hass = fakeHass({
      responses: {
        "music_assistant.play_media": (call: ServiceCall) => {
          if (call.data?.username !== undefined) throw userNotFound(String(call.data.username));
          throw new Error("Player busy");
        },
      },
    });
    const { api, notes } = setup(hass, () => MAPPED_USER);
    assert.equal(await api.playMedia("media_player.kitchen", "apple_music://track/1"), false);
    assert.equal(hass.calls.length, 2);
    assert.equal(notes.length, 1);
    assert.equal(notes[0]!.text, "Failed: Player busy");
    assert.equal(notes[0]!.level, "error");
    assert.equal(notes.some((n) => n.text.includes(MAPPED_USER)), false);
  });

  it("a different error is not retried", async () => {
    const hass = fakeHass({
      responses: {
        "music_assistant.play_media": () => {
          throw { code: "service_validation_error", message: "Validation error: bad enqueue", translation_key: "invalid_enqueue" };
        },
      },
    });
    const { api, notes } = setup(hass, () => MAPPED_USER);
    assert.equal(await api.playMedia("media_player.kitchen", "apple_music://track/1"), false);
    assert.equal(hass.calls.length, 1, "only the first call happened");
    assert.equal(notes.some((n) => n.text.includes(MAPPED_USER)), false);
  });
});