/** Small SVG cover (dev only: fixed colors are fine here). */
function cover(label, hue, round = false) {
  const shape = round ? `<circle cx="50" cy="50" r="50" fill="hsl(${hue} 50% 45%)"/>` : `<rect width="100" height="100" fill="hsl(${hue} 50% 45%)"/>`;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${shape}` +
    `<circle cx="50" cy="50" r="28" fill="hsl(${hue} 60% 70%)" opacity="0.5"/>` +
    `<text x="50" y="58" font-family="sans-serif" font-size="20" text-anchor="middle" fill="hsl(${hue} 30% 12%)">${label}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}
const initials = (name) => name.split(/[^A-Za-z0-9]+/).filter(Boolean).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
const artistRef = (name, i) => ({ media_type: "artist", uri: `library://artist/${100 + i}`, name, version: "", image: null });
const albumRef = (name, i) => ({ media_type: "album", uri: `library://album/${200 + i}`, name, version: "", image: null });

const ARTISTS = ["Demo Artist", "The Placeholders", "Lorem Ipsum Trio", "Nova Sample", "Mock Orchestra", "Echo Test", "Stub & Fixture", "Null Pointer", "Async Avenue", "Cache Miss"];
const ALBUMS = ["Night Drive", "Blue Hours", "Field Notes", "Paper Moon", "Static Bloom", "Small Hours", "Low Tide", "Afterglow", "Late Bus", "Glass Garden", "North Window", "Quiet Engines", "Soft Reset", "Long Weekend"];
const PLAYLISTS = ["Morning Mix", "Focus Flow", "Late Night Jazz", "Road Trip", "Rainy Day", "Workout Beats", "Sunday Brunch", "Deep Focus", "Kitchen Radio", "Dinner Party"];
const TRACKS = ["City Lights", "Slow Motion", "Window Seat", "Second Wind", "Northern Line", "Ten to Two", "Open Water", "Last Call", "Paper Planes", "Night Shift", "Carousel", "Undertow", "Silver Lining", "Daybreak", "Tin Roof", "Bright Side", "Static", "Harbor", "Lantern", "Overpass", "Moth & Flame", "Sidewalk", "Saltwater", "Echo Park"];
const STATIONS = ["Demo FM", "Sample Jazz Radio", "Test Talk 24", "Lo-Fi Placeholder", "Radio Mockingbird", "Fixture Classic", "Stub Radio Nord", "Null Radio"];
const PROVIDER_STATIONS = ["Demo Radio 1", "Demo Radio 2", "Sample Radio Wien", "Placeholder Radio Pop", "Radio Lorem", "Ipsum Radio Klassik", "Test Radio Nachrichten", "Radio Fixture Kids", "Mock Radio Rock", "Radio Async"];
const BOOK_TITLES = ["The Placeholder Chronicles", "Lorem and the Sea", "A Short History of Stubs", "Night of the Mock", "Fixture Island", "The Async Detective", "Cache and Carry", "Null and Void", "Echoes of Tomorrow", "The Sample Garden", "Notes from Nowhere", "The Quiet Engine"];
/** 36 books: one page of 30 and "Load more". */
const BOOKS = [...BOOK_TITLES, ...Array.from({ length: 24 }, (_, i) => `Demo Saga, Part ${i + 1}`)];

function build(type, names, extra, scheme = "library") {
  return names.map((name, i) => ({
    media_type: type,
    uri: `${scheme}://${type}/${i + 1}`,
    name,
    version: "",
    image: (type === "radio" && i === 3) || (type === "audiobook" && i === 5) ? null : cover(initials(name), (i * 47 + type.length * 31) % 360, type === "artist"),
    favorite: false,
    explicit: null,
    ...extra(i),
  }));
}

function demoLibrary(ownStations) {
  return {
    album: build("album", ALBUMS, (i) => ({ artists: [artistRef(ARTISTS[i % ARTISTS.length], i % ARTISTS.length)], favorite: i % 3 === 0 })),
    artist: build("artist", ARTISTS, (i) => ({ favorite: i % 4 === 0 })),
    playlist: build("playlist", PLAYLISTS, (i) => ({ owner: i % 3 === 0 ? "Demo User" : "Music Assistant", favorite: i % 2 === 0 })),
    track: build("track", TRACKS, (i) => ({
      artists: [artistRef(ARTISTS[(i + 2) % ARTISTS.length], (i + 2) % ARTISTS.length)],
      album: albumRef(ALBUMS[i % ALBUMS.length], i % ALBUMS.length),
      explicit: i === 3,
      favorite: i % 5 === 0,
    })),
    radio: ownStations ? build("radio", STATIONS, (i) => ({ favorite: i % 3 === 1 })) : [],
    audiobook: build("audiobook", BOOKS, (i) => ({ favorite: i === 2 })),
    podcast: [],
  };
}

/** Provider stations (search only); one with a LAN http cover that does not load. */
const providerStations = build("radio", PROVIDER_STATIONS, (i) => (i === 2 ? { image: "http://music-assistant.invalid:8095/imageproxy?path=demo" } : {}), "demo_radio");

/** Deterministic shuffle (seeded), so screenshots stay the same; each call moves the seed. */
function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
function permute(list, seed) {
  const rnd = seeded(seed);
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
let randomCalls = 0;

/** Apply an optional catalog to cloned fixture data. The mock still owns all HA calls. */
export async function prepareCatalog(fixtures, mode, params, tab) {
  if (!["demo", "empty", "noradio", "loading", "error", "failall", "snapshot"].includes(mode)) throw new Error("Unknown catalog: " + mode);
  const items = demoLibrary(tab === "favorites" || params.get("mine") === "1");
  for (const [type, list] of Object.entries(items)) {
    fixtures.library[type].items = mode === "empty" || (mode === "noradio" && type === "radio") ? []
      : tab === "favorites" ? list.map(item => ({ ...item, favorite: true })) : list;
  }
  fixtures.search.radio = mode === "empty" || mode === "noradio" ? [] : [...fixtures.library.radio.items, ...providerStations];
  fixtures.search.audiobooks = fixtures.library.audiobook.items;
  let snapshot;
  if (mode === "snapshot") {
    const response = await fetch("/dist/preview-catalog.json");
    if (!response.ok) throw new Error("Missing local dist/preview-catalog.json");
    snapshot = await response.json();
  }
  return { mode, tab, ordered, snapshot };
}

function ordered(items, orderBy, type) {
  const byName = [...items].sort((a, b) => a.name.localeCompare(b.name));
  const base = type.length * 7;
  switch (orderBy) {
    case "name":
    case "sort_name":
      return byName;
    case "name_desc":
    case "sort_name_desc":
      return byName.reverse();
    case "last_played_desc":
      return permute(byName, base + 1);
    case "last_played":
      return permute(byName, base + 1).reverse();
    case "play_count_desc":
      return permute(byName, base + 2);
    case "play_count":
      return permute(byName, base + 2).reverse();
    case "timestamp_added_desc":
      return permute(byName, base + 3);
    case "timestamp_added":
      return permute(byName, base + 3).reverse();
    case "random":
    case "random_play_count":
      randomCalls += 1;
      return permute(byName, base + 10 + randomCalls);
    default:
      return byName;
  }
}
