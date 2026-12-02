// Allowlist of the live preview: only the three MA read services (with return_response) and
// WS media_player/browse_media pass; every controlling call is refused.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { checkProxyRequest, checkServiceCall, checkWsCommand } from "../../tools/live-preview/policy.mjs";

const PLAYER = { entity_id: "media_player.living_room" };

describe("live preview policy: services", () => {
  it("allows search and get_library with return_response and without target", () => {
    for (const service of ["search", "get_library"]) {
      const result = checkServiceCall({ domain: "music_assistant", service, data: { config_entry_id: "x", name: "a" }, returnResponse: true });
      assert.equal(result.allowed, true, service);
    }
  });

  it("allows get_queue for media_player targets with return_response", () => {
    assert.equal(checkServiceCall({ domain: "music_assistant", service: "get_queue", data: {}, target: PLAYER, returnResponse: true }).allowed, true);
    assert.equal(
      checkServiceCall({ domain: "music_assistant", service: "get_queue", target: { entity_id: [PLAYER.entity_id, "media_player.kitchen"] }, returnResponse: true }).allowed,
      true,
    );
  });

  it("refuses the read services without return_response", () => {
    for (const service of ["search", "get_library", "get_queue"]) {
      const target = service === "get_queue" ? PLAYER : undefined;
      for (const returnResponse of [false, undefined, "true", 1]) {
        const result = checkServiceCall({ domain: "music_assistant", service, data: {}, target, returnResponse });
        assert.equal(result.allowed, false, `${service} with returnResponse=${String(returnResponse)}`);
      }
    }
  });

  it("refuses every controlling Music Assistant service", () => {
    for (const service of ["play_media", "transfer_queue", "play_announcement", "set_queue_options", "unknown"]) {
      const result = checkServiceCall({ domain: "music_assistant", service, data: { media_id: "x" }, target: PLAYER, returnResponse: true });
      assert.equal(result.allowed, false, service);
      assert.match(result.reason, /allowlist/);
    }
  });

  it("refuses all media_player services, button.press and other domains", () => {
    const blocked = [
      ["media_player", "media_play_pause"],
      ["media_player", "media_play"],
      ["media_player", "media_pause"],
      ["media_player", "media_next_track"],
      ["media_player", "media_previous_track"],
      ["media_player", "media_seek"],
      ["media_player", "volume_set"],
      ["media_player", "volume_mute"],
      ["media_player", "shuffle_set"],
      ["media_player", "repeat_set"],
      ["media_player", "turn_on"],
      ["media_player", "turn_off"],
      ["media_player", "join"],
      ["media_player", "unjoin"],
      ["media_player", "clear_playlist"],
      ["media_player", "play_media"],
      ["media_player", "browse_media"],
      ["button", "press"],
      ["homeassistant", "restart"],
      ["script", "turn_on"],
      ["tts", "speak"],
    ];
    for (const [domain, service] of blocked) {
      for (const returnResponse of [false, true]) {
        const result = checkServiceCall({ domain, service, data: {}, target: PLAYER, returnResponse });
        assert.equal(result.allowed, false, `${domain}.${service}`);
      }
    }
  });

  it("refuses odd targets and malformed requests", () => {
    assert.equal(checkServiceCall({ domain: "music_assistant", service: "get_queue", target: { area_id: "x" }, returnResponse: true }).allowed, false);
    assert.equal(checkServiceCall({ domain: "music_assistant", service: "get_queue", target: { ...PLAYER, device_id: "d" }, returnResponse: true }).allowed, false);
    assert.equal(checkServiceCall({ domain: "music_assistant", service: "get_queue", target: { entity_id: "button.x" }, returnResponse: true }).allowed, false);
    assert.equal(checkServiceCall({ domain: "music_assistant", service: "get_queue", returnResponse: true }).allowed, false);
    assert.equal(checkServiceCall({ domain: "music_assistant", service: "search", target: PLAYER, returnResponse: true }).allowed, false);
    assert.equal(checkServiceCall({ domain: "music_assistant", service: "search", data: "x", returnResponse: true }).allowed, false);
    assert.equal(checkServiceCall({ domain: "music_assistant", service: "toString", returnResponse: true }).allowed, false);
    assert.equal(checkServiceCall({ domain: "constructor", service: "search", returnResponse: true }).allowed, false);
    assert.equal(checkServiceCall(null).allowed, false);
    assert.equal(checkServiceCall([]).allowed, false);
  });
});

describe("live preview policy: WebSocket", () => {
  it("allows media_player/browse_media for a media_player", () => {
    const msg = { type: "media_player/browse_media", entity_id: "media_player.living_room", media_content_id: "library://album/1", media_content_type: "album" };
    assert.equal(checkWsCommand(msg).allowed, true);
  });

  it("refuses every other command and extra keys", () => {
    for (const type of [
      "call_service",
      "execute_script",
      "config_entries/get",
      "lovelace/resources",
      "lovelace/resources/create",
      "lovelace/config/save",
      "subscribe_events",
      "auth/long_lived_access_token",
      "config/entity_registry/update",
      "media_player/join",
    ]) {
      assert.equal(checkWsCommand({ type, entity_id: "media_player.living_room" }).allowed, false, type);
    }
    assert.equal(checkWsCommand({ type: "media_player/browse_media", entity_id: "media_player.x", domain: "media_player" }).allowed, false);
    assert.equal(checkWsCommand({ type: "media_player/browse_media", entity_id: "button.x" }).allowed, false);
    assert.equal(checkWsCommand({ type: "media_player/browse_media" }).allowed, false);
    assert.equal(checkWsCommand(undefined).allowed, false);
  });
});

describe("live preview policy: proxy", () => {
  it("forwards GET/HEAD of relative HA URLs", () => {
    assert.equal(checkProxyRequest("GET", "/api/media_player_proxy/media_player.x?token=t&cache=1").allowed, true);
    assert.equal(checkProxyRequest("HEAD", "/api/image_proxy/image.x?token=t").allowed, true);
    assert.equal(checkProxyRequest("GET", "/local/demo.png").allowed, true);
  });

  it("refuses other methods, traversal, the websocket and foreign paths", () => {
    assert.equal(checkProxyRequest("POST", "/api/services/media_player/media_play").allowed, false);
    assert.equal(checkProxyRequest("DELETE", "/api/media_player_proxy/x").allowed, false);
    assert.equal(checkProxyRequest("GET", "/api/../config").allowed, false);
    assert.equal(checkProxyRequest("GET", "/local/%2e%2e/secrets.yaml").allowed, false);
    assert.equal(checkProxyRequest("GET", "/api/websocket").allowed, false);
    assert.equal(checkProxyRequest("GET", "/auth/token").allowed, false);
    assert.equal(checkProxyRequest("GET", "/config").allowed, false);
  });
});
