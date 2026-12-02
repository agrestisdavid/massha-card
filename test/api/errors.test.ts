// Verifies error classification, localization and preservation of raw diagnostics.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ERROR_REASONS, classifyError, errorMessage } from "../../src/api/errors.ts";
import { MaApi, MaApiError, errorDetail, errorReason, errorText, rawError } from "../../src/api/ma.ts";
import { CONFIG_ENTRY_ID, fakeHass } from "../helpers/fixtures.ts";

/** Shape of a rejected hass.callService/callWS (home-assistant-js-websocket). */
const haError = (code: string | number, message: string, extra: Record<string, unknown> = {}) => ({ code, message, ...extra });

describe("classifyError", () => {
  const cases: [unknown, string][] = [
    [haError("service_validation_error", "Config entry not found"), "config_entry"],
    [haError("service_validation_error", "Entry not found"), "config_entry"],
    [haError("service_validation_error", "Entry not loaded"), "entry_not_loaded"],
    [haError("home_assistant_error", "No active queue found"), "no_queue"],
    [haError("unknown_error", "Media not found: apple_music://album/1"), "not_found"],
    [haError("not_found", "Service music_assistant.nope not found"), "not_found"],
    [haError("home_assistant_error", "media_player.kitchen is unavailable"), "unavailable"],
    [haError("invalid_format", "extra keys not allowed @ data['search_options']"), "invalid"],
    [haError("service_validation_error", "Something else", { translation_key: "invalid_media_type" }), "invalid"],
    [haError("unauthorized", "Unauthorized"), "unauthorized"],
    [haError(3, "Connection lost"), "connection"],
    [3, "connection"],
    [haError("timeout", "Timeout while waiting"), "timeout"],
    [new Error("Request timed out"), "timeout"],
    // Newer HA (core #191243/#193471) on an older Music Assistant server.
    [haError("service_validation_error", "This action requires a newer Music Assistant server version.", { translation_key: "server_too_old" }), "unsupported"],
    [haError("home_assistant_error", "Command requires schema 101"), "unsupported"],
    [haError("home_assistant_error", "The player is not playing from a Music Assistant queue.", { translation_key: "no_active_queue" }), "no_queue"],
    [haError("home_assistant_error", "Music Assistant returned a strange answer"), "unknown"],
    ["plain text", "unknown"],
    [haError("toString", "Unrecognized error"), "unknown"],
  ];
  for (const [err, reason] of cases) {
    it(`${JSON.stringify(err)} -> ${reason}`, () => {
      assert.equal(classifyError(err).reason, reason);
    });
  }

  it("keeps the raw message and HA's code", () => {
    assert.deepEqual(classifyError(haError("home_assistant_error", "No active queue found")), {
      reason: "no_queue",
      raw: "No active queue found",
      haCode: "home_assistant_error",
    });
    assert.equal(errorMessage({ error: "x" }), "x");
    assert.ok(ERROR_REASONS.includes("unknown"));
  });
});

describe("MaApiError reasons and errorText()", () => {
  it("reads carry reason and raw message", async () => {
    const hass = fakeHass({
      responses: {
        "music_assistant.get_queue": () => {
          throw haError("home_assistant_error", "No active queue found");
        },
      },
    });
    const api = new MaApi({ hass: () => hass, configEntryId: () => CONFIG_ENTRY_ID, notify: () => {} });
    const err = await api.getQueue("media_player.patio").catch((e: unknown) => e);
    assert.ok(err instanceof MaApiError);
    assert.equal(err.code, "service");
    assert.equal(err.reason, "no_queue");
    assert.equal(err.raw, "No active queue found");
    assert.equal(err.haCode, "home_assistant_error");
    assert.equal(errorReason(err), "no_queue");
    assert.equal(rawError(err), "No active queue found");
  });

  it("setup errors keep their code as reason", async () => {
    const hass = fakeHass({ language: "de" });
    const api = new MaApi({ hass: () => hass, configEntryId: () => undefined, notify: () => {} });
    const err = await api.search({ query: "x" }).catch((e: unknown) => e);
    assert.ok(err instanceof MaApiError);
    assert.equal(err.reason, "no_config_entry");
    assert.match(errorText(hass, err), /config_entry_id/);
    assert.equal(errorText(hass, new MaApiError("no_hass", "x")), "Keine Verbindung zu Home Assistant");
  });

  it("unknown errors show the raw message as an addition", () => {
    const hass = fakeHass({ language: "de" });
    assert.equal(errorText(hass, haError("home_assistant_error", "Strange")), "Fehlgeschlagen: Strange");
    assert.equal(errorDetail(hass, haError("home_assistant_error", "Strange")), "Strange", "under a localized title");
    assert.equal(errorDetail(hass, new MaApiError("no_config_entry", "x")), errorText(hass, new MaApiError("no_config_entry", "x")));
  });

  it("known reasons show a localized message", () => {
    const hass = fakeHass({ language: "de" });
    const text = errorText(hass, haError("home_assistant_error", "No active queue found"));
    assert.equal(text, "Dieser Lautsprecher hat keine aktive Music-Assistant-Warteschlange.");
  });

  it("controls notify with errorText()", async () => {
    const hass = fakeHass({ language: "de" });
    hass.callService = async () => {
      throw haError("home_assistant_error", "Strange");
    };
    const notes: string[] = [];
    const api = new MaApi({ hass: () => hass, configEntryId: () => CONFIG_ENTRY_ID, notify: (text) => notes.push(text) });
    assert.equal(await api.next("media_player.living_room"), false);
    assert.deepEqual(notes, ["Fehlgeschlagen: Strange"]);
  });
});
