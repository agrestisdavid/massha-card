// Mock `hass` for the preview: states/entities/devices and MA answers from the anonymized
// fixtures in test/fixtures/. Service calls are logged and simulated (state changes).

const FIXTURE_FILES = {
  states: "hass/states.json",
  entities: "hass/entities.json",
  devices: "hass/devices.json",
  meta: "meta.json",
  search: "ma/search.json",
  queue: "ma/queue.json",
  // Newer HA (core #191243/#193471): complete queues and hass.services per HA version.
  queueFull: "ma/queue-full.json",
  services: "hass/services-frontend.json",
  browseAlbum: "ma/browse-album.json",
  browsePlaylist: "ma/browse-playlist.json",
  browseArtist: "ma/browse-artist.json",
  browseArtistProvider: "ma/browse-artist-provider.json",
  // HA 2027.1 (core #196965): Music Assistant's browse tree.
  browseTree: "ma/browse-tree.json",
};
const LIBRARY_TYPES = ["track", "album", "artist", "playlist", "radio", "podcast", "audiobook"];

export async function loadFixtures(base = "/test/fixtures/") {
  const get = async (file) => {
    const res = await fetch(base + file);
    if (!res.ok) throw new Error(`fixture ${file}: HTTP ${res.status}`);
    return res.json();
  };
  const fx = {};
  for (const [key, file] of Object.entries(FIXTURE_FILES)) fx[key] = await get(file);
  fx.library = {};
  for (const type of LIBRARY_TYPES) fx.library[type] = await get(`ma/library-${type}.json`);
  return fx;
}

const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const nowIso = () => new Date().toISOString();

/**
 * Fixture states with the position of every player that has one anchored at "now" (playing
 * players run from their media_position, paused ones keep it), so the preview and screenshots
 * show a running track instead of one that ended long ago.
 */
export function freshStates(fixtureStates, now = nowIso()) {
  const states = structuredClone(fixtureStates);
  for (const stateObj of Object.values(states)) {
    if (stateObj.attributes && typeof stateObj.attributes.media_position === "number") {
      stateObj.attributes.media_position_updated_at = now;
    }
  }
  return states;
}

function haError(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

function matches(item, query) {
  if (!query) return true;
  const q = query.toLowerCase();
  const names = [item.name, ...(item.artists ?? []).map((a) => a.name), item.album?.name];
  return names.some((n) => typeof n === "string" && n.toLowerCase().includes(q));
}

const CATEGORY_TYPES = {
  artists: "artist",
  albums: "album",
  tracks: "track",
  playlists: "playlist",
  radio: "radio",
  audiobooks: "audiobook",
  podcasts: "podcast",
};

/**
 * Queue modes of the mock, i.e. which Home Assistant it plays:
 * - basic: HA 2026.11 (live): get_queue without fields (current + next item + count)
 * - full:  HA with core #191243 (2026.12): get_queue with limit/offset and queue_items
 * - jump:  HA with core #193471 (2027.1): additionally music_assistant.play_queue_item, and
 *          browse_media lists the folders of Music Assistant (core #196965)
 */
export const QUEUE_MODES = { basic: "2026.11", full: "2026.12", jump: "2027.1" };

/** Queue item of a media item from the fixtures (mock only). */
function queueItemOf(item, id) {
  return {
    queue_item_id: id,
    name: `${(item.artists ?? []).map((a) => a.name).join(", ") || item.name} - ${item.name}`,
    duration: item.media_type === "track" ? 200 : null,
    media_item: structuredClone(item),
    stream_title: null,
    stream_details: null,
  };
}

/**
 * @param fx fixtures from loadFixtures()
 * @param options { language, darkMode, latency, queue: "basic"|"full"|"jump", queuePaging, onLog(entry), onChange(hass) }
 */
export function createMockHass(fx, options = {}) {
  const latency = options.latency ?? 150;
  let language = options.language ?? "de";
  let darkMode = options.darkMode ?? false;
  let states = freshStates(fx.states);
  let hass;
  /** Service and WS calls still waiting for their (simulated) answer. */
  let inflight = 0;
  const queueMode = options.queue in QUEUE_MODES && (options.queue === "basic" || fx.queueFull) ? options.queue : "basic";
  /** Full mode: the complete queue per player (items of queue-full.json, else queue.json without a list). */
  let queues = initialQueues();
  let nextQueueId = 1;

  function initialQueues() {
    if (queueMode === "basic") return {};
    const out = {};
    for (const [id, q] of Object.entries(fx.queue)) {
      const full = fx.queueFull?.[id];
      const { queue_items: list, ...details } = structuredClone(full ?? { ...q, queue_items: [q.current_item, q.next_item].filter(Boolean) });
      const current = list[details.current_index];
      if (options.queuePaging && current) {
        // Unfolding fetches one page back; leave further pages in both directions.
        const index = 125;
        details.current_index = index;
        const items = Array.from({ length: 250 }, (_, i) => ({
          ...(i === index ? current : list[i % list.length]), queue_item_id: `paged-${i}`,
        }));
        out[id] = { details, list: items };
      } else {
        out[id] = { details, list };
      }
    }
    return out;
  }

  const log = (entry) => options.onLog?.({ time: new Date(), ...entry });

  function build() {
    hass = {
      states,
      entities: fx.entities,
      devices: fx.devices,
      locale: { language, number_format: "language", time_format: "language" },
      language,
      themes: { darkMode },
      user: { id: "demo-user", name: "Demo", is_admin: false },
      config: { version: `${QUEUE_MODES[queueMode]}.0` },
      callService,
      callWS,
      hassUrl: (path = "") => path,
    };
    const services = fx.services?.[QUEUE_MODES[queueMode]];
    if (services) hass.services = services;
    return hass;
  }

  /** get_queue answer of the full mode: details from the list, queue_items by offset/limit. */
  function fullQueue(entityId, data) {
    const q = queues[entityId];
    if (!q) throw haError("home_assistant_error", "No active queue found");
    if (data.offset && !data.limit) throw haError("service_validation_error", "An offset requires a limit greater than 0.");
    const index = q.list.length ? Math.min(q.details.current_index ?? 0, q.list.length - 1) : null;
    const details = {
      ...q.details,
      items: q.list.length,
      current_index: index,
      current_item: index === null ? null : q.list[index],
      next_item: index === null ? null : (q.list[index + 1] ?? null),
    };
    if (!data.limit) return details;
    const offset = data.offset ?? 0;
    return { ...details, queue_items: q.list.slice(offset, offset + data.limit) };
  }

  /** Full mode: plays the list item at `index` on the player. */
  function playIndex(entityId, index) {
    const q = queues[entityId];
    const item = q?.list[index];
    if (!item) return false;
    q.details.current_index = index;
    const media = item.media_item ?? { media_type: "track", uri: `mock://item/${item.queue_item_id}`, name: item.name, artists: [] };
    startTrack(entityId, media);
    return true;
  }

  /** Full mode: what play_media does to the list (enqueue play/replace/next/add). */
  function enqueue(entityId, data) {
    const q = queues[entityId];
    if (!q) return false;
    const found = [].concat(data.media_id).map(findItem).filter(Boolean);
    const media = found.flatMap((item) => (["track", "radio"].includes(item.media_type) ? [item] : fx.search.tracks.slice(0, 3)));
    const items = (media.length ? media : [fx.search.tracks[0]]).map((m) => queueItemOf(m, `mock-${nextQueueId++}`));
    const current = q.details.current_index ?? -1;
    const mode = data.enqueue ?? "play";
    if (mode === "replace") {
      q.list = items;
      return playIndex(entityId, 0);
    }
    if (mode === "add") {
      q.list.push(...items);
      return false;
    }
    q.list.splice(current + 1, 0, ...items);
    return mode === "play" && playIndex(entityId, current + 1);
  }

  function publish() {
    build();
    options.onChange?.(hass);
  }

  function setEntity(id, state, attributes = {}) {
    const old = states[id];
    if (!old) return;
    const next = { ...old, attributes: { ...old.attributes, ...attributes }, last_updated: nowIso() };
    if (state !== undefined && state !== old.state) {
      next.state = state;
      next.last_changed = next.last_updated;
    }
    states = { ...states, [id]: next };
  }

  function currentPosition(stateObj) {
    const a = stateObj.attributes;
    if (typeof a.media_position !== "number") return 0;
    let pos = a.media_position;
    if (stateObj.state === "playing") pos += (Date.now() - Date.parse(a.media_position_updated_at)) / 1000;
    return Math.min(pos, a.media_duration ?? pos);
  }

  function findItem(uri) {
    for (const list of Object.values(fx.search)) for (const item of list) if (item.uri === uri) return item;
    for (const page of Object.values(fx.library)) for (const item of page.items) if (item.uri === uri) return item;
    for (const page of Object.values(fx.browseTree?.folders ?? {})) for (const child of page.children) {
      if (child.media_content_id === uri) {
        return { media_type: /:\/\/(\w+)\//.exec(uri)?.[1], uri, name: child.title, version: "", image: child.thumbnail, artists: [] };
      }
    }
    return undefined;
  }

  function startTrack(entityId, track) {
    setEntity(entityId, "playing", {
      media_content_id: track.uri,
      media_title: track.name,
      media_artist: (track.artists ?? []).map((a) => a.name).join(", ") || undefined,
      media_album_name: track.album?.name,
      media_duration: track.media_type === "radio" ? undefined : 200,
      media_position: 0,
      media_position_updated_at: nowIso(),
      entity_picture: track.image ?? undefined,
    });
  }

  function simulateMediaPlayer(service, entityId, data) {
    const s = states[entityId];
    if (!s) throw haError("not_found", `Entity ${entityId} not found`);
    if (s.state === "unavailable") throw haError("service_validation_error", `${entityId} is unavailable`);
    const a = s.attributes;
    switch (service) {
      case "media_play_pause": {
        const playing = s.state === "playing";
        setEntity(entityId, playing ? "paused" : "playing", { media_position: currentPosition(s), media_position_updated_at: nowIso() });
        break;
      }
      case "media_next_track":
      case "media_previous_track": {
        const q = queues[entityId];
        if (q?.list.length) {
          const step = service === "media_next_track" ? 1 : -1;
          const index = Math.max(0, Math.min(q.list.length - 1, (q.details.current_index ?? 0) + step));
          playIndex(entityId, index);
          break;
        }
        const tracks = fx.search.tracks;
        const index = tracks.findIndex((t) => t.uri === a.media_content_id);
        const step = service === "media_next_track" ? 1 : -1;
        startTrack(entityId, tracks[(index + step + tracks.length) % tracks.length]);
        break;
      }
      case "media_seek":
        setEntity(entityId, undefined, { media_position: data.seek_position, media_position_updated_at: nowIso() });
        break;
      case "volume_set":
        setEntity(entityId, undefined, { volume_level: data.volume_level });
        break;
      case "volume_mute":
        setEntity(entityId, undefined, { is_volume_muted: data.is_volume_muted });
        break;
      case "shuffle_set":
        setEntity(entityId, undefined, { shuffle: data.shuffle });
        break;
      case "repeat_set":
        setEntity(entityId, undefined, { repeat: data.repeat });
        break;
      case "turn_on":
        setEntity(entityId, "idle");
        break;
      case "turn_off":
        setEntity(entityId, "off");
        break;
      // Music Assistant reports the group list on every member (leader first).
      case "join": {
        const current = a.group_members?.length ? a.group_members : [entityId];
        const members = [...new Set([...current, ...[].concat(data.group_members ?? [])])];
        for (const id of members) setEntity(id, undefined, { group_members: members });
        break;
      }
      case "unjoin": {
        const rest = (a.group_members ?? []).filter((id) => id !== entityId);
        for (const id of rest) setEntity(id, undefined, { group_members: rest.length > 1 ? rest : [] });
        setEntity(entityId, undefined, { group_members: [] });
        break;
      }
      case "clear_playlist":
        if (queues[entityId]) {
          queues[entityId].list = [];
          queues[entityId].details.current_index = null;
        }
        setEntity(entityId, "idle", { media_title: undefined, media_artist: undefined, media_album_name: undefined });
        break;
      default:
        break;
    }
  }

  function search(data) {
    if (options.catalog?.snapshot) {
      const key = String(data.name ?? "").toLowerCase() + ":" + (data.media_type ?? []).join(",");
      return options.catalog.snapshot.search?.[key] ?? {};
    }
    const limit = data.limit ?? 5;
    const types = data.media_type ? [].concat(data.media_type) : undefined;
    const out = {};
    for (const [category, list] of Object.entries(fx.search)) {
      const wanted = !types || types.includes(CATEGORY_TYPES[category]);
      out[category] = wanted ? list.filter((item) => matches(item, data.name)).slice(0, limit) : [];
    }
    return out;
  }

  function library(data) {
    const page = fx.library[data.media_type];
    if (!page) throw haError("service_validation_error", `invalid media_type ${data.media_type}`);
    let items = page.items.filter((i) => (data.favorite === undefined || i.favorite === data.favorite) && matches(i, data.search));
    const order = data.order_by ?? "name";
    if (options.catalog?.snapshot) {
      items = options.catalog.snapshot.library?.[`${data.media_type}:${order}:${data.favorite === true ? "fav" : "all"}`] ?? [];
    } else if (options.catalog) {
      items = options.catalog.ordered(items, order, data.media_type);
    } else {
      if (order.startsWith("name")) items = [...items].sort((x, y) => x.name.localeCompare(y.name));
      if (order.endsWith("_desc")) items.reverse();
    }
    const limit = data.limit ?? 25;
    const offset = data.offset ?? 0;
    return { items: items.slice(offset, offset + limit), limit, offset, order_by: order, media_type: data.media_type };
  }

  async function callService(domain, service, data = {}, target, notifyOnError, returnResponse) {
    inflight += 1;
    try {
      return await serviceCall(domain, service, data, target, returnResponse);
    } finally {
      inflight -= 1;
    }
  }

  async function serviceCall(domain, service, data, target, returnResponse) {
    log({ kind: "service", domain, service, data, target, returnResponse: Boolean(returnResponse) });
    await delay(latency);
    const context = { id: `mock-${Date.now()}`, parent_id: null, user_id: "demo-user" };
    const entityId = Array.isArray(target?.entity_id) ? target.entity_id[0] : target?.entity_id;
    let response;
    if (domain === "music_assistant") {
      if ("config_entry_id" in data && data.config_entry_id !== fx.meta.config_entry_id) {
        throw haError("service_validation_error", "Config entry not found");
      }
      if ("search_options" in data) throw haError("invalid_format", "extra keys not allowed @ data['search_options']");
      if (options.catalog && ["get_library", "search"].includes(service)) {
        const { mode, tab } = options.catalog;
        if (mode === "loading") return new Promise(() => {});
        const partialError = service === "get_library"
          ? data.media_type === "album" || (tab === "favorites" && data.media_type === "radio")
          : data.media_type?.includes("radio") && !["a", "radio"].includes(data.name);
        if (mode === "failall" || (mode === "error" && partialError)) throw haError("timeout", "Music Assistant did not answer in time");
      }
      switch (service) {
        case "search":
          response = search(data);
          break;
        case "get_library":
          response = library(data);
          break;
        case "get_queue": {
          if (queueMode === "basic") {
            // HA 2026.11 registers get_queue without fields.
            const extra = Object.keys(data)[0];
            if (extra) throw haError("invalid_format", `extra keys not allowed @ data['${extra}']`);
            const q = fx.queue[entityId];
            if (!q) throw haError("home_assistant_error", "No active queue found");
            response = { [entityId]: q };
          } else {
            response = { [entityId]: fullQueue(entityId, data) };
          }
          break;
        }
        case "play_queue_item": {
          if (queueMode !== "jump") throw haError("not_found", "Service music_assistant.play_queue_item not found");
          const q = queues[entityId];
          if (!q) throw haError("home_assistant_error", "The player is not playing from a Music Assistant queue.");
          const index = q.list.findIndex((item) => item.queue_item_id === data.queue_item_id);
          if (index < 0) throw haError("home_assistant_error", `Queue item ${data.queue_item_id} not found`);
          playIndex(entityId, index);
          break;
        }
        case "play_media": {
          const ids = [].concat(data.media_id);
          const item = findItem(data.start_item ?? ids[0]);
          if (states[entityId]?.state === "unavailable") throw haError("service_validation_error", `${entityId} is unavailable`);
          if (queues[entityId]) {
            enqueue(entityId, data);
          } else if (!data.enqueue || data.enqueue === "play" || data.enqueue === "replace") {
            startTrack(entityId, ["track", "radio"].includes(item?.media_type) ? item : fx.search.tracks[0]);
          }
          break;
        }
        case "transfer_queue": {
          const source = data.source_player ?? Object.keys(states).find((id) => states[id].state === "playing");
          if (source && states[source]) {
            const src = states[source];
            if (queues[source]) {
              queues[entityId] = { details: { ...queues[source].details, name: states[entityId].attributes.friendly_name }, list: queues[source].list };
              queues[source] = { details: { ...queues[source].details, current_index: null }, list: [] };
            }
            setEntity(entityId, "playing", { ...src.attributes, friendly_name: states[entityId].attributes.friendly_name, media_position_updated_at: nowIso() });
            setEntity(source, "idle");
          }
          break;
        }
        default:
          throw haError("not_found", `Service music_assistant.${service} not found`);
      }
    } else if (domain === "media_player") {
      simulateMediaPlayer(service, entityId, data);
    } else if (domain === "button" && service === "press") {
      setEntity(entityId, nowIso());
    } else {
      throw haError("not_found", `Service ${domain}.${service} not found`);
    }
    if (returnResponse && response === undefined) throw haError("service_validation_error", "Service does not return a response");
    if (!returnResponse && response !== undefined) throw haError("service_validation_error", "Service call requires responses but caller did not ask for responses");
    publish();
    return returnResponse ? { context, response } : { context };
  }

  async function callWS(msg) {
    inflight += 1;
    try {
      return await wsCall(msg);
    } finally {
      inflight -= 1;
    }
  }

  /**
   * Browse of a provider artist (live: the provider catalog): the fixture for its artist, else
   * the search albums of that artist in the live format ("Artist - Album").
   */
  function browseProviderArtist(id) {
    if (fx.browseArtistProvider?.media_content_id === id) return fx.browseArtistProvider;
    const artist = fx.search.artists.find((a) => a.uri === id);
    if (!artist) return undefined;
    const children = fx.search.albums
      .filter((album) => (album.artists ?? []).some((a) => a.uri === id))
      .map((album) => ({
        title: `${artist.name} - ${album.name}`,
        media_class: "album",
        media_content_type: "music",
        media_content_id: album.uri,
        children_media_class: null,
        can_play: true,
        can_expand: true,
        can_search: true,
        search_media_classes: null,
        thumbnail: album.image ?? null,
      }));
    return { ...fx.browseArtist, title: artist.name, media_content_id: id, thumbnail: artist.image ?? null, children };
  }

  /** Root and folders: the browse tree of Music Assistant only from HA 2027.1 on. */
  function browseFolders(id) {
    const tree = fx.browseTree;
    if (!tree) return undefined;
    if (queueMode === "jump") return id ? tree.folders[id] : tree.root;
    return id ? undefined : { ...tree.root, children: tree.root.children.filter((child) => child.media_content_type !== "folder") };
  }

  /** Browse answers for library and provider URIs (HA's MA browse accepts both, verified live). */
  function browse(id) {
    const match = /^([\w-]+):\/\/(album|playlist|artist)\//.exec(id);
    if (!match) return undefined;
    const [, provider, type] = match;
    if (provider === "library") {
      return type === "album" ? fx.browseAlbum : type === "playlist" ? fx.browsePlaylist : fx.browseArtist;
    }
    if (type === "artist") return browseProviderArtist(id);
    // Provider album/playlist: the fixture tracks under the requested id.
    return { ...(type === "album" ? fx.browseAlbum : fx.browsePlaylist), media_content_id: id };
  }

  async function wsCall(msg) {
    log({ kind: "ws", type: msg.type, data: msg });
    await delay(latency);
    if (msg.type === "media_player/browse_media") {
      const id = String(msg.media_content_id ?? "");
      const result = !id || msg.media_content_type === "folder" ? browseFolders(id) : browse(id);
      if (result) return result;
      throw haError("browse_media_failed", `Media not found: ${id}`);
    }
    throw haError("unknown_command", `Unknown command ${msg.type}`);
  }

  build();
  return {
    get hass() {
      return hass;
    },
    /** Number of calls still waiting for an answer (the preview waits for 0). */
    get pending() {
      return inflight;
    },
    setLanguage(lang) {
      language = lang;
      publish();
    },
    setDarkMode(value) {
      darkMode = value;
      publish();
    },
    reset() {
      states = freshStates(fx.states);
      queues = initialQueues();
      publish();
    },
    /** basic | full | jump (see QUEUE_MODES). */
    get queueMode() {
      return queueMode;
    },
  };
}
