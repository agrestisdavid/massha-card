#!/usr/bin/env node
// Generates synthetic HA and Music Assistant fixtures with invented names, IDs and images.
// Run with node test/fixtures/build.mjs.

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const DIR = dirname(fileURLToPath(import.meta.url));
export const CONFIG_ENTRY_ID = "01JDEMOENTRY0000000000000A";
const OTHER_ENTRY_ID = "01JDEMOCAST00000000000000B";

/** Small local SVG cover as data URI (fixtures only; the card itself has no fixed colors). */
function cover(label, hue, round = false) {
  const shape = round
    ? `<circle cx="50" cy="50" r="50" fill="hsl(${hue} 55% 45%)"/>`
    : `<rect width="100" height="100" fill="hsl(${hue} 55% 45%)"/>`;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${shape}` +
    `<circle cx="50" cy="50" r="28" fill="hsl(${hue} 60% 70%)" opacity="0.55"/>` +
    `<text x="50" y="58" font-family="sans-serif" font-size="22" text-anchor="middle" fill="hsl(${hue} 30% 12%)">${label}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

const ref = (media_type, uri, name, extra = {}) => ({ media_type, uri, name, version: "", image: null, ...extra });

const artists = {
  demo: ref("artist", "apple_music://artist/100001", "Demo Artist"),
  placeholders: ref("artist", "apple_music://artist/100002", "The Placeholders"),
  lorem: ref("artist", "apple_music://artist/100003", "Lorem Ipsum Trio"),
  nova: ref("artist", "apple_music://artist/100004", "Nova Sample"),
};
const libArtists = {
  demo: ref("artist", "library://artist/11", "Demo Artist"),
  placeholders: ref("artist", "library://artist/12", "The Placeholders"),
  lorem: ref("artist", "library://artist/13", "Lorem Ipsum Trio"),
};

const albums = {
  night: { ...ref("album", "apple_music://album/200001", "Night Drive", { image: cover("ND", 210) }), favorite: false, explicit: null, discart_image: null, artists: [artists.demo] },
  blue: { ...ref("album", "apple_music://album/200002", "Blue Hours", { image: cover("BH", 250) }), favorite: true, explicit: null, discart_image: null, artists: [artists.placeholders] },
  field: { ...ref("album", "apple_music://album/200003", "Field Notes", { version: "Deluxe Edition", image: cover("FN", 30) }), favorite: false, explicit: true, discart_image: null, artists: [artists.lorem] },
};

// The album reference of a track carries its image as a plain URL string.
const albumRef = (a) => ({ media_type: "album", uri: a.uri, name: a.name, version: a.version, image: a.image });

function track(id, name, artistList, album, extra = {}) {
  return {
    media_type: "track",
    uri: `apple_music://track/${id}`,
    name,
    version: "",
    image: album.image,
    favorite: false,
    explicit: null,
    artists: artistList,
    album: albumRef(album),
    ...extra,
  };
}

const tracks = [
  track(300001, "Night Drive", [artists.demo], albums.night),
  track(300002, "City Lights", [artists.demo, artists.nova], albums.night, { explicit: true }),
  track(300003, "Blue Hour", [artists.placeholders], albums.blue, { favorite: true }),
  track(300004, "Paper Planes", [artists.lorem], albums.field, { version: "Live" }),
  track(300005, "Quiet Morning", [artists.placeholders], albums.blue),
];

const playlists = [
  { ...ref("playlist", "apple_music--demo1234://playlist/pl.demo0001", "Morning Mix", { image: cover("MM", 140) }), favorite: true, explicit: null },
  { ...ref("playlist", "apple_music--demo1234://playlist/pl.demo0002", "Focus Flow", { image: cover("FF", 290) }), favorite: false, explicit: null },
];

const radio = [
  { ...ref("radio", "radio_demo://radio/demo-fm", "Demo FM", { image: cover("FM", 0) }), favorite: false, explicit: null },
  { ...ref("radio", "radio_demo://radio/sample-jazz", "Sample Jazz Radio", { image: null }), favorite: true, explicit: null },
];

const podcasts = [
  { ...ref("podcast", "radio_demo://podcast/test-talk", "The Test Talk", { image: cover("TT", 180) }), favorite: false, explicit: null },
];

const audiobooks = [
  { ...ref("audiobook", "library://audiobook/1", "A Sample Story", { image: cover("SS", 60) }), favorite: false, explicit: null, artists: [ref("artist", "library://artist/90", "Jane Reader")] },
];

const searchArtists = Object.values(artists).map((a, i) => ({
  ...a,
  image: i === 3 ? null : cover(a.name.split(" ").map((w) => w[0]).join("").slice(0, 2), 320 - i * 40, true),
  favorite: i === 0,
  explicit: null,
  fanart_image: null,
}));

const search = {
  artists: searchArtists,
  albums: Object.values(albums),
  tracks,
  playlists,
  radio,
  audiobooks,
  podcasts,
};

const toLibrary = (item, id) => {
  const type = item.media_type;
  const copy = structuredClone(item);
  copy.uri = `library://${type}/${id}`;
  if (copy.artists) copy.artists = copy.artists.map((a) => ({ ...a, uri: a.uri.replace(/^apple_music:\/\/artist\/1000/, "library://artist/") }));
  if (copy.album) copy.album = { ...copy.album, uri: copy.album.uri.replace(/^apple_music:\/\/album\/2000/, "library://album/") };
  return copy;
};

const library = {
  track: tracks.map((t, i) => toLibrary(t, 31 + i)),
  album: Object.values(albums).map((a, i) => toLibrary(a, 21 + i)),
  artist: searchArtists.slice(0, 3).map((a, i) => ({ ...toLibrary(a, 11 + i) })),
  playlist: playlists.map((p, i) => toLibrary(p, 41 + i)),
  radio: [],
  podcast: podcasts.map((p, i) => toLibrary(p, 51 + i)),
  audiobook: [],
};

function libraryResponse(mediaType, items, limit = 25, offset = 0, order_by = "name") {
  return { items, limit, offset, order_by, media_type: mediaType };
}

function browseChild(media_class, title, id, thumbnail, canExpand) {
  return {
    title,
    media_class,
    media_content_type: "music",
    media_content_id: id,
    children_media_class: null,
    can_play: true,
    can_expand: canExpand,
    can_search: canExpand,
    search_media_classes: null,
    thumbnail,
  };
}

function browseRoot(media_class, title, id, childClass, children) {
  return {
    title,
    media_class,
    media_content_type: media_class,
    media_content_id: id,
    children_media_class: childClass,
    can_play: true,
    can_expand: true,
    can_search: true,
    search_media_classes: media_class === "artist" ? ["album"] : null,
    thumbnail: null,
    not_shown: 0,
    children,
  };
}

const browse = {
  album: browseRoot(
    "album",
    "Night Drive",
    "library://album/21",
    "track",
    [
      ["Night Drive", 31],
      ["City Lights", 32],
      ["Neon Rain", 36],
      ["Last Exit", 37],
    ].map(([name, id]) => browseChild("track", `Demo Artist - ${name}`, `library://track/${id}`, albums.night.image, false)),
  ),
  playlist: browseRoot(
    "playlist",
    "Morning Mix",
    "library://playlist/41",
    "track",
    tracks.map((t, i) => browseChild("track", `${t.artists[0].name} - ${t.name}`, `library://track/${31 + i}`, t.image, false)),
  ),
  artist: browseRoot(
    "artist",
    "Demo Artist",
    "library://artist/11",
    "album",
    // HA titles the artist's albums "Artist - Album".
    [browseChild("album", "Demo Artist - Night Drive", "library://album/21", albums.night.image, true)],
  ),
  // Provider artist: HA's MA browse lists the provider catalog,
  // including albums that are neither in the library nor in a search answer.
  artistProvider: browseRoot(
    "artist",
    "Demo Artist",
    artists.demo.uri,
    "album",
    [
      ["Night Drive", albums.night.uri, albums.night.image],
      ["Early Demos", "apple_music://album/200004", cover("ED", 90)],
      ["Live at the Test Hall", "apple_music://album/200005", null],
    ].map(([name, uri, image]) => browseChild("album", `Demo Artist - ${name}`, uri, image, true)),
  ),
};

/**
 * Music Assistant's browse tree as HA 2027.1 passes it on (core PR 196965). A folder's id holds its
 * path and its name; HA has no media class for radio, live sources, episodes and audiobooks.
 */
const folderId = (path, name) => JSON.stringify([path, name]);
const LOGO = "/api/brands/integration/music_assistant/logo.png";
const folder = (path, name, thumbnail = null) => ({
  ...browseChild("directory", name, folderId(path, name), thumbnail, true),
  media_content_type: "folder",
  can_play: false,
  can_search: false,
});
const folderPage = (path, name, children) => ({ ...browseRoot("directory", name, folderId(path, name), "directory", children), media_content_type: "folder", can_play: false, can_search: false });
const rootEntry = (title, id, type) => ({
  ...browseChild(type === "app" ? "app" : "directory", title, id, LOGO, true),
  media_content_type: type,
  can_play: false,
  can_search: false,
});
const station = (id, name, hue) => browseChild("music", name, `soundscapes://radio/${id}`, cover(name.slice(0, 2).toUpperCase(), hue), false);

const browseTree = {
  root: {
    ...browseRoot("directory", "Music Assistant", "", "directory", [
      ...["Artists", "Albums", "Tracks", "Playlists", "Radio stations", "Podcasts", "Audiobooks"].map((title) =>
        rootEntry(title, title === "Radio stations" ? "radio" : title.toLowerCase(), "music_assistant")),
      folder("apple_music--demo1234://", "Apple Music", LOGO),
      folder("filesystem_local--demo5678://", "Music files", LOGO),
      folder("soundscapes://", "Soundscapes", LOGO),
      folder("live_sources://", "Live sources", LOGO),
      rootEntry("My media", "media-source://media_source", "app"),
      rootEntry("Radio Browser", "media-source://radio_browser", "app"),
    ]),
    media_content_type: "music_assistant",
    can_play: false,
  },
  folders: Object.fromEntries([
    folderPage("apple_music--demo1234://", "Apple Music", [
      folder("apple_music--demo1234://albums", "Albums"),
      folder("apple_music--demo1234://playlists", "Playlists"),
    ]),
    folderPage("apple_music--demo1234://albums", "Albums", [
      browseChild("album", "Demo Artist - Night Drive", "library://album/21", albums.night.image, true),
      browseChild("album", "The Placeholders - Blue Hours", "library://album/22", albums.blue.image, true),
    ]),
    folderPage("apple_music--demo1234://playlists", "Playlists", [browseChild("playlist", "Morning Mix", "library://playlist/41", null, true)]),
    folderPage("filesystem_local--demo5678://", "Music files", [
      folder("filesystem_local--demo5678://Field recordings", "Field recordings"),
      folder("filesystem_local--demo5678://Empty", "Empty"),
      browseChild("track", "Demo Artist - Night Drive", "filesystem_local--demo5678://track/Night Drive.flac", albums.night.image, false),
      browseChild("directory", "The Demo Chronicles", "filesystem_local--demo5678://audiobook/Chronicles.m4b", null, false),
      browseChild("episode", "Pilot", "filesystem_local--demo5678://podcast_episode/Pilot.mp3", null, false),
    ]),
    folderPage("filesystem_local--demo5678://Field recordings", "Field recordings", [
      browseChild("track", "Harbour", "filesystem_local--demo5678://track/Field recordings/Harbour.flac", null, false),
    ]),
    folderPage("filesystem_local--demo5678://Empty", "Empty", []),
    folderPage("soundscapes://", "Soundscapes", [
      folder("soundscapes://browse/fire", "Fire"),
      folder("soundscapes://browse/rain", "Rain"),
      folder("soundscapes://browse/water", "Water"),
    ]),
    folderPage("soundscapes://browse/fire", "Fire", [station("FIRE", "Fireplace", 20)]),
    folderPage("soundscapes://browse/rain", "Rain", [
      station("RAIN1", "Rain on a Tent", 200),
      station("RAIN2", "Tin Roof", 220),
      station("RAIN3", "Distant Thunder", 260),
    ]),
    folderPage("soundscapes://browse/water", "Water", [station("OCEAN", "Slow Ocean", 190)]),
    folderPage("live_sources://", "Live sources", [browseChild("music", "Record player", "demo_player://audio_source/line_in", null, false)]),
  ].map((page) => [page.media_content_id, page])),
};

function queueItem(id, t, duration) {
  const album = Object.values(albums).find((a) => a.uri === t.album.uri);
  return {
    queue_item_id: id,
    name: `${t.artists.map((a) => a.name).join(", ")} - ${t.name}`,
    duration,
    media_item: {
      ...t,
      artists: t.artists.map((a) => ({ ...a, favorite: false, explicit: null, fanart_image: null })),
      // The queue album also has artists, discart_image, explicit and favorite.
      album: { ...t.album, artists: album?.artists ?? [], discart_image: null, explicit: null, favorite: album?.favorite ?? false },
    },
    stream_title: null,
    stream_details: { provider: "apple_music", item_id: t.uri.split("/").pop(), content_type: "aac", sample_rate: 44100, bit_depth: 16, bit_rate: 256 },
  };
}

const queue = {
  "media_player.living_room": {
    queue_id: "demo_queue_living",
    active: true,
    name: "Living Room",
    items: 12,
    shuffle_enabled: false,
    repeat_mode: "all",
    current_index: 3,
    elapsed_time: 74,
    current_item: queueItem("qi-0003", tracks[0], 214),
    next_item: queueItem("qi-0004", tracks[1], 187),
  },
  "media_player.kitchen": {
    queue_id: "demo_queue_kitchen",
    active: true,
    name: "Kitchen",
    items: 0,
    shuffle_enabled: false,
    repeat_mode: "off",
    current_index: null,
    elapsed_time: 0,
    current_item: null,
    next_item: null,
  },
  // Ready (idle) player that keeps its queue and last medium, as Music Assistant does.
  "media_player.studio": {
    queue_id: "demo_queue_studio",
    active: true,
    name: "Studio",
    items: 5,
    shuffle_enabled: false,
    repeat_mode: "off",
    current_index: 4,
    elapsed_time: 95,
    current_item: queueItem("qi-0105", tracks[4], 245),
    next_item: null,
  },
};

// Full queues for Home Assistant versions whose get_queue takes `limit`/`offset` (HA core
// #191243): the complete answer per player, `queue_items` holding every item. A responder
// slices `queue_items` by offset/limit (and drops it without a limit). `items` is the length of
// the list; current and next item sit at their absolute index, matching queue.json where the
// players overlap (living room: current qi-0003, next qi-0004).
const LONG_QUEUE_LENGTH = 64;
const WORDS_A = ["Silver", "Paper", "Velvet", "Echo", "Amber", "Hollow", "Golden", "Distant", "Northern", "Electric", "Winter", "Open"];
const WORDS_B = ["Lanterns", "Rivers", "Signals", "Gardens", "Static", "Harbor", "Mornings", "Shadows", "Waves", "Letters", "Engines", "Skies"];
const ARTIST_CYCLE = [[artists.demo], [artists.placeholders], [artists.lorem], [artists.nova], [artists.demo, artists.nova]];
const ALBUM_CYCLE = [albums.night, albums.blue, albums.field];

/** Invented track at queue position `i` (deterministic). */
function longTrack(i) {
  const album = ALBUM_CYCLE[i % ALBUM_CYCLE.length];
  return track(310000 + i, `${WORDS_A[i % WORDS_A.length]} ${WORDS_B[(i * 5 + 3) % WORDS_B.length]}`, ARTIST_CYCLE[i % ARTIST_CYCLE.length], album);
}

function longQueueItems() {
  const items = [];
  for (let i = 0; i < LONG_QUEUE_LENGTH; i++) {
    const id = `qi-${String(i).padStart(4, "0")}`;
    if (i === 3) items.push(queueItem(id, tracks[0], 214));
    else if (i === 4) items.push(queueItem(id, tracks[1], 187));
    else if (i === 40) {
      // A radio station in the queue: no album, no duration.
      items.push({ queue_item_id: id, name: radio[0].name, duration: null, media_item: { ...radio[0] }, stream_title: null, stream_details: null });
    } else if (i === 41) {
      // An item without media details (MA sends media_item null when it lost them).
      items.push({ queue_item_id: id, name: "Unknown Artist - Lost Signal", duration: 199, media_item: null, stream_title: null, stream_details: null });
    } else items.push(queueItem(id, longTrack(i), 150 + ((i * 37) % 150)));
  }
  return items;
}

const living = longQueueItems();
const studioItems = [tracks[2], tracks[3], tracks[1], tracks[0], tracks[4]].map((t, i) => queueItem(`qi-01${String(i + 1).padStart(2, "0")}`, t, i === 4 ? 245 : 180 + i * 13));
const queueFull = {
  "media_player.living_room": { ...queue["media_player.living_room"], items: living.length, queue_items: living },
  "media_player.kitchen": { ...queue["media_player.kitchen"], queue_items: [] },
  "media_player.studio": { ...queue["media_player.studio"], items: studioItems.length, queue_items: studioItems },
};

// Frontend service descriptions for basic, pageable and selectable queues. Sections group
// form fields for display only; call data is flat.
const PLAY_MEDIA_TARGET = { entity: [{ domain: ["media_player"], integration: "music_assistant", device_class: ["speaker"], supported_features: [512] }] };
const number = (min, max) => ({ selector: { number: { min, max, step: 1, mode: "box" } } });
const text = (extra = {}) => ({ selector: { text: {} }, ...extra });
const maBase = {
  search: {
    name: "Search Music Assistant",
    description: "Performs a global search on the Music Assistant library and all providers.",
    fields: {
      config_entry_id: { required: true, selector: { config_entry: { integration: "music_assistant" } } },
      name: text({ required: true }),
      search_options: { collapsed: true, fields: { limit: number(1, 100), library_only: { selector: { boolean: {} } } } },
    },
    response: { optional: false },
  },
  get_queue: { name: "Get playerQueue details (advanced)", description: "Retrieves the details of the currently active queue of a Music Assistant player.", fields: {}, target: PLAY_MEDIA_TARGET, response: { optional: false } },
  play_media: { name: "Play media", description: "Plays media on a Music Assistant player with more fine-grained control options.", fields: { media_id: { required: true, selector: { object: {} } } }, target: PLAY_MEDIA_TARGET },
};
const getQueueWithItems = {
  ...maBase.get_queue,
  description: "Retrieves the details and the items of the currently active queue of a Music Assistant player.",
  fields: { limit: { default: 0, example: 25, ...number(0, 500) }, offset: { default: 0, example: 25, ...number(0, 1000000) }, username: text({ example: "demo" }) },
};
const servicesFrontend = {
  _source: "Abridged Music Assistant service descriptions for basic, pageable and selectable queues (HA core #191243 and #193471).",
  "2026.11": { music_assistant: maBase },
  "2026.12": { music_assistant: { ...maBase, get_queue: getQueueWithItems } },
  "2027.1": {
    music_assistant: {
      ...maBase,
      get_queue: getQueueWithItems,
      play_queue_item: {
        name: "Play queue item",
        description: "Plays an item of the currently active queue of a Music Assistant player.",
        fields: { queue_item_id: text({ required: true, example: "qi-0001" }), username: text({ example: "demo" }) },
        target: PLAY_MEDIA_TARGET,
      },
    },
  },
};

const NOW = "2026-11-30T12:00:00.000000+00:00";
const MA_FEATURES = 8320575; // MA speaker (no turn_on/turn_off)
const GROUP_FEATURES = 7796287; // MA group player (no grouping bit)

function state(entity_id, s, attributes) {
  return { entity_id, state: s, attributes, last_changed: NOW, last_reported: NOW, last_updated: NOW, context: { id: "01JDEMOCONTEXT000000000000", parent_id: null, user_id: null } };
}

/** Relative artwork URL through the HA media player proxy. */
const proxyPicture = (entityId, cache) => `/api/media_player_proxy/${entityId}?token=demo-access-token&cache=${cache}`;

function maPlayer(name, extra = {}) {
  return {
    group_members: [],
    volume_level: 0.3,
    is_volume_muted: false,
    media_content_type: "music",
    app_id: "music_assistant",
    source: name,
    shuffle: false,
    repeat: "off",
    mass_player_type: "player",
    active_queue: `demo_queue_${name.toLowerCase().replace(/\W+/g, "_")}`,
    device_class: "speaker",
    icon: "mdi:speaker",
    friendly_name: name,
    supported_features: MA_FEATURES,
    entity_picture_local: null,
    ...extra,
  };
}

const t0 = tracks[0];
const states = {
  "media_player.living_room": state(
    "media_player.living_room",
    "playing",
    maPlayer("Living Room", {
      volume_level: 0.35,
      media_content_id: t0.uri,
      media_duration: 214,
      media_position: 74,
      media_position_updated_at: NOW,
      media_title: t0.name,
      media_artist: "Demo Artist",
      media_album_name: "Night Drive",
      media_album_artist: "Demo Artist",
      repeat: "all",
      entity_picture: albums.night.image,
    }),
  ),
  "media_player.kitchen": state("media_player.kitchen", "idle", maPlayer("Kitchen", { volume_level: 0.2 })),
  "media_player.office": state(
    "media_player.office",
    "paused",
    maPlayer("Office", {
      volume_level: 0.15,
      is_volume_muted: true,
      media_content_id: tracks[2].uri,
      media_duration: 201,
      media_position: 163,
      media_position_updated_at: NOW,
      media_title: tracks[2].name,
      media_artist: "The Placeholders",
      media_album_name: "Blue Hours",
      shuffle: true,
      entity_picture: albums.blue.image,
    }),
  ),
  // Idle player that still reports its last track. The entity has proxy artwork; the queue has a CDN image.
  "media_player.studio": state(
    "media_player.studio",
    "idle",
    maPlayer("Studio", {
      volume_level: 0.4,
      media_content_id: tracks[4].uri,
      media_duration: 245,
      media_position: 95,
      media_position_updated_at: NOW,
      media_title: tracks[4].name,
      media_artist: "The Placeholders",
      media_album_name: "Blue Hours",
      entity_picture: proxyPicture("media_player.studio", "demo0005"),
    }),
  ),
  // External source on a MA player (AirPlay from a phone): foreign app_id, no MA queue.
  "media_player.patio": state(
    "media_player.patio",
    "paused",
    maPlayer("Patio", {
      app_id: "com.apple.tvairplayd",
      source: "AirPlay",
      active_queue: null,
      volume_level: 0.25,
      media_content_id: "airplay://demo-stream",
      media_duration: 1800,
      media_position: 600,
      media_position_updated_at: NOW,
      media_title: "Sunday Talk",
      media_artist: "Demo Host",
    }),
  ),
  // Unavailable MA player: the MA attributes are gone, only the registry knows it.
  "media_player.bedroom": state("media_player.bedroom", "unavailable", {
    restored: true,
    device_class: "speaker",
    icon: "mdi:speaker",
    friendly_name: "Bedroom",
    supported_features: MA_FEATURES,
  }),
  "media_player.everywhere": state(
    "media_player.everywhere",
    "idle",
    // MA group players report their members like real ones do.
    maPlayer("Everywhere", {
      mass_player_type: "group",
      supported_features: GROUP_FEATURES,
      volume_level: undefined,
      is_volume_muted: undefined,
      group_members: ["media_player.living_room", "media_player.kitchen"],
    }),
  ),
  // Dashboard display (device_class tv) on MA: not a speaker.
  "media_player.hall_display": state("media_player.hall_display", "idle", maPlayer("Hall Display", { device_class: "tv" })),
  // Hidden MA player: only offered when configured explicitly.
  "media_player.garage": state("media_player.garage", "idle", maPlayer("Garage")),
  // Not Music Assistant.
  "media_player.tv": state("media_player.tv", "off", { device_class: "tv", friendly_name: "TV", supported_features: 21437 }),
  // HA media_player group (not MA).
  "media_player.downstairs": state("media_player.downstairs", "idle", { entity_id: ["media_player.living_room", "media_player.kitchen"], friendly_name: "Downstairs", supported_features: 3208767 }),
  // MA favorite buttons ("unknown" until pressed once, then an ISO timestamp).
  "button.living_room_favorite_current_song": state("button.living_room_favorite_current_song", "unknown", { friendly_name: "Living Room Favorite current song" }),
  "button.kitchen_favorite_current_song": state("button.kitchen_favorite_current_song", "2026-11-29T18:00:00.000000+00:00", { friendly_name: "Kitchen Favorite current song" }),
  "button.office_favorite_current_song": state("button.office_favorite_current_song", "unknown", { friendly_name: "Office Favorite current song" }),
  "button.bedroom_favorite_current_song": state("button.bedroom_favorite_current_song", "unavailable", { friendly_name: "Bedroom Favorite current song", restored: true }),
  "button.studio_favorite_current_song": state("button.studio_favorite_current_song", "unknown", { friendly_name: "Studio Favorite current song" }),
  "button.patio_favorite_current_song": state("button.patio_favorite_current_song", "unknown", { friendly_name: "Patio Favorite current song" }),
  "sensor.outdoor_temperature": state("sensor.outdoor_temperature", "7.5", { unit_of_measurement: "°C", device_class: "temperature", friendly_name: "Outdoor temperature" }),
};
for (const s of Object.values(states)) {
  for (const [k, v] of Object.entries(s.attributes)) if (v === undefined) delete s.attributes[k];
}

// hass.entities in the HA frontend format (entity_registry/list_for_display as mapped by
// the frontend): default fields (name, area_id, hidden, entity_category) are left out, there is
// no has_entity_name (hn) any more and np ("device") is new for entities named after their
// device; `name` (en) is only the entity part, e.g. on buttons.
function regEntry(entity_id, platform, device_id, extra = {}) {
  return {
    entity_id,
    device_id,
    labels: [],
    platform,
    ...(device_id && platform === "music_assistant" ? { np: "device" } : {}),
    ...extra,
  };
}
const favoriteEntry = (entity_id, device_id) =>
  regEntry(entity_id, "music_assistant", device_id, { translation_key: "favorite_now_playing", name: "Favorite current song" });

const entities = {
  "media_player.living_room": regEntry("media_player.living_room", "music_assistant", "dev_living"),
  "media_player.kitchen": regEntry("media_player.kitchen", "music_assistant", "dev_kitchen"),
  "media_player.office": regEntry("media_player.office", "music_assistant", "dev_office"),
  "media_player.bedroom": regEntry("media_player.bedroom", "music_assistant", "dev_bedroom"),
  "media_player.everywhere": regEntry("media_player.everywhere", "music_assistant", "dev_everywhere"),
  "media_player.hall_display": regEntry("media_player.hall_display", "music_assistant", "dev_hall"),
  "media_player.garage": regEntry("media_player.garage", "music_assistant", "dev_garage", { hidden: true }),
  "media_player.tv": regEntry("media_player.tv", "demo_tv", "dev_tv"),
  "media_player.downstairs": regEntry("media_player.downstairs", "group", undefined),
  "media_player.studio": regEntry("media_player.studio", "music_assistant", "dev_studio"),
  "media_player.patio": regEntry("media_player.patio", "music_assistant", "dev_patio"),
  "button.living_room_favorite_current_song": favoriteEntry("button.living_room_favorite_current_song", "dev_living"),
  "button.kitchen_favorite_current_song": favoriteEntry("button.kitchen_favorite_current_song", "dev_kitchen"),
  "button.office_favorite_current_song": favoriteEntry("button.office_favorite_current_song", "dev_office"),
  "button.bedroom_favorite_current_song": favoriteEntry("button.bedroom_favorite_current_song", "dev_bedroom"),
  "button.studio_favorite_current_song": favoriteEntry("button.studio_favorite_current_song", "dev_studio"),
  "button.patio_favorite_current_song": favoriteEntry("button.patio_favorite_current_song", "dev_patio"),
  "sensor.outdoor_temperature": regEntry("sensor.outdoor_temperature", "demo_weather", "dev_weather"),
};
for (const e of Object.values(entities)) if (e.device_id === undefined) delete e.device_id;

function device(id, name, config_entries, primary = config_entries[0]) {
  return { id, name, name_by_user: null, config_entries, primary_config_entry: primary, area_id: null, manufacturer: "Demo", model: "Demo Speaker" };
}

const devices = {
  dev_living: device("dev_living", "Living Room", [CONFIG_ENTRY_ID]),
  dev_kitchen: device("dev_kitchen", "Kitchen", [OTHER_ENTRY_ID, CONFIG_ENTRY_ID], OTHER_ENTRY_ID),
  dev_office: device("dev_office", "Office", [CONFIG_ENTRY_ID]),
  dev_bedroom: device("dev_bedroom", "Bedroom", [CONFIG_ENTRY_ID]),
  dev_everywhere: device("dev_everywhere", "Everywhere", [CONFIG_ENTRY_ID]),
  dev_hall: device("dev_hall", "Hall Display", [CONFIG_ENTRY_ID]),
  dev_garage: device("dev_garage", "Garage", [CONFIG_ENTRY_ID]),
  dev_studio: device("dev_studio", "Studio", [CONFIG_ENTRY_ID]),
  dev_patio: device("dev_patio", "Patio", [CONFIG_ENTRY_ID]),
  dev_tv: device("dev_tv", "TV", ["01JDEMOTV0000000000000000C"]),
  dev_weather: device("dev_weather", "Weather", ["01JDEMOWEATHER00000000000D"]),
};

function write(name, data) {
  const file = join(DIR, name);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
}

write("hass/states.json", states);
write("hass/entities.json", entities);
write("hass/devices.json", devices);
write("ma/search.json", search);
for (const [type, items] of Object.entries(library)) write(`ma/library-${type}.json`, libraryResponse(type, items));
write("ma/queue.json", queue);
write("ma/queue-full.json", queueFull);
write("hass/services-frontend.json", servicesFrontend);
write("ma/browse-album.json", browse.album);
write("ma/browse-playlist.json", browse.playlist);
write("ma/browse-artist.json", browse.artist);
write("ma/browse-artist-provider.json", browse.artistProvider);
write("ma/browse-tree.json", browseTree);
write("meta.json", {
  config_entry_id: CONFIG_ENTRY_ID,
  note: "Invented data matching Home Assistant and Music Assistant response shapes; see build.mjs.",
  files: {
    "hass/*.json": "hass.states, hass.entities, hass.devices",
    "hass/services.json": "frozen extract of ha_list_services for the contract test (not generated here; field names, types and targets only)",
    "ma/search.json": "response of music_assistant.search",
    "ma/library-<media_type>.json": "response of music_assistant.get_library",
    "ma/queue.json": "response of music_assistant.get_queue (keyed by entity id)",
    "ma/queue-full.json": "complete get_queue answers for HA with limit/offset (core #191243): queue_items holds the whole queue; slice it by offset/limit",
    "hass/services-frontend.json": "hass.services (music_assistant only) as the frontend holds it, for HA 2026.11, 2026.12 (get_queue limit) and 2027.1 (play_queue_item)",
    "hass/services-next.json": "frozen extract in the ha_list_services format for get_queue with limit/offset and play_queue_item (from the HA core PR diffs, not generated here)",
    "ma/browse-<type>.json": "result of WS media_player/browse_media",
    "ma/browse-artist-provider.json": "browse_media of a provider artist (apple_music://artist/…): provider catalog",
    "ma/browse-tree.json": "browse_media of HA 2027.1 (core #196965): the root with Music Assistant's browse tree, and its folders by media_content_id",
  },
});
console.log("fixtures written to", DIR);
