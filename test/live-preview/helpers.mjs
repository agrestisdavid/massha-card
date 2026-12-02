// Fakes for the live preview tests: a Home Assistant client without network and invented
// data only (no real entity ids, names or tokens).

export const FAKE_TOKEN = "fake-long-lived-token.ABCDEFGHIJKLMNOP.0123456789";
export const FAKE_ENTRY = "01JDEMOENTRY0000000000000A";

export function fakeStates() {
  return [
    {
      entity_id: "media_player.living_room",
      state: "playing",
      attributes: {
        friendly_name: "Living Room",
        mass_player_type: "player",
        active_queue: "media_player.living_room",
        supported_features: 4127295,
        entity_picture: "/api/media_player_proxy/media_player.living_room?token=entity-access-token&cache=abc",
        // A misbehaving integration that leaks the long-lived token into a state:
        debug_note: `seen ${FAKE_TOKEN}`,
      },
      last_changed: "2026-11-30T10:00:00+00:00",
      last_updated: "2026-11-30T10:00:00+00:00",
    },
    {
      entity_id: "button.living_room_favorite",
      state: "unknown",
      attributes: { friendly_name: "Living Room Favorite" },
      last_changed: "2026-11-30T10:00:00+00:00",
      last_updated: "2026-11-30T10:00:00+00:00",
    },
    // The rest of the house: must never reach the browser.
    ...PRIVATE_STATES,
  ];
}

/** Invented private entities the live preview must filter out. */
export const PRIVATE_STATES = [
  { entity_id: "camera.front_door", state: "idle", attributes: { access_token: "camera-access-token-demo", entity_picture: "/api/camera_proxy/camera.front_door?token=camera-access-token-demo" } },
  { entity_id: "person.demo", state: "home", attributes: { latitude: 1.234, longitude: 5.678, friendly_name: "Demo Person" } },
  { entity_id: "alarm_control_panel.house", state: "armed_away", attributes: {} },
  { entity_id: "button.router_restart", state: "unknown", attributes: { friendly_name: "Router restart" } },
].map((s) => ({ ...s, last_changed: "2026-11-30T10:00:00+00:00", last_updated: "2026-11-30T10:00:00+00:00" }));

export function fakeEntityRegistry() {
  return {
    entity_categories: { 0: "config", 1: "diagnostic" },
    entities: [
      { ei: "media_player.living_room", di: "dev1", pl: "music_assistant", tk: "media_player", lb: [] },
      { ei: "button.living_room_favorite", di: "dev1", pl: "music_assistant", tk: "favorite_now_playing", ec: 0, np: ["x"] },
      { ei: "camera.front_door", di: "dev_cam", pl: "demo_cam" },
      { ei: "person.demo", pl: "person" },
      { ei: "alarm_control_panel.house", di: "dev_alarm", pl: "demo_alarm" },
      { ei: "button.router_restart", di: "dev_router", pl: "demo_router" },
    ],
  };
}

export function fakeDevices() {
  return [
    {
      id: "dev1",
      name: "Living Room",
      name_by_user: null,
      config_entries: [FAKE_ENTRY],
      primary_config_entry: FAKE_ENTRY,
      area_id: null,
      manufacturer: "Demo",
      model: "Demo Speaker",
      // Private details the card does not need:
      connections: [["mac", "02:00:00:00:00:01"]],
      identifiers: [["demo", "serial-0001"]],
      configuration_url: "http://10.0.0.99/setup",
      serial_number: "SN-DEMO-0001",
    },
    { id: "dev_cam", name: "Front door", config_entries: ["01JDEMOCAM000000000000000Z"], primary_config_entry: "01JDEMOCAM000000000000000Z" },
    { id: "dev_router", name: "Router", config_entries: ["01JDEMOROUTER0000000000000"], configuration_url: "http://10.0.0.1" },
  ];
}

export function fakeThemes() {
  return {
    default_theme: "demo-theme",
    default_dark_theme: null,
    themes: {
      "demo-theme": {
        "primary-color": "#112233",
        "card-background-color": "var(--demo-surface)",
        modes: {
          light: { "demo-surface": "#ffffff", "primary-text-color": "#111111" },
          dark: { "demo-surface": "#000000", "primary-text-color": "#eeeeee" },
        },
      },
    },
  };
}

/**
 * Fake HA client: answers the read commands of the bridge, records every message and lets
 * a test push events. `responses["domain.service"]` may be a value or a function(msg).
 */
export function fakeHa({ responses = {}, browse } = {}) {
  const calls = [];
  const subscriptions = new Map();
  return {
    calls,
    haVersion: "2026.11.3",
    async call(msg) {
      calls.push(structuredClone(msg));
      switch (msg.type) {
        case "get_states":
          return fakeStates();
        case "config/entity_registry/list_for_display":
          return fakeEntityRegistry();
        case "config/device_registry/list":
          return fakeDevices();
        case "frontend/get_themes":
          return fakeThemes();
        case "get_config":
          return { language: "de", latitude: 1.23, location_name: "Somewhere" };
        case "media_player/browse_media":
          if (browse) return browse(msg);
          return { title: "Demo Album", media_content_id: msg.media_content_id, media_class: "album", children: [] };
        case "call_service": {
          const handler = responses[`${msg.domain}.${msg.service}`];
          if (handler === undefined) throw { code: "not_found", message: `Service ${msg.domain}.${msg.service} not found` };
          const response = typeof handler === "function" ? await handler(msg) : handler;
          return { context: { id: "ctx1", parent_id: null, user_id: null }, response };
        }
        default:
          throw { code: "unknown_command", message: `Unknown command ${msg.type}` };
      }
    },
    async subscribeEvents(type, handler) {
      subscriptions.set(type, handler);
      return async () => subscriptions.delete(type);
    },
    emit(type, event) {
      subscriptions.get(type)?.(event);
    },
    onClose() {},
    close() {},
  };
}

/** All service calls that reached the fake HA. */
export function serviceCalls(ha) {
  return ha.calls.filter((m) => m.type === "call_service").map((m) => `${m.domain}.${m.service}`);
}
