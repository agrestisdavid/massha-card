#!/usr/bin/env node
// Builds the invented fixtures of the discover, radio and audiobooks tests (no real data).
// Usage: node test/discover/fixtures/build.mjs
import { writeFileSync } from "node:fs";
const dir = new URL("./", import.meta.url);
const ref = (type, n, name) => ({ media_type: type, uri: `library://${type}/${n}`, name, version: "", image: null });
const item = (type, n, name, extra = {}) => ({ media_type: type, uri: `library://${type}/${n}`, name, version: "", image: null, favorite: false, explicit: null, ...extra });
const ARTISTS = ["Demo Artist", "The Placeholders", "Lorem Ipsum Trio", "Nova Sample", "Mock Orchestra"];
const lib = {
  playlist: ["Morning Mix", "Focus Flow", "Late Night Jazz", "Road Trip", "Rainy Day"].map((name, i) => item("playlist", 10 + i, name, { owner: "Demo User", favorite: i % 2 === 1 })),
  album: ["Night Drive", "Blue Hours", "Field Notes", "Paper Moon", "Static Bloom", "Low Tide"].map((name, i) => item("album", 20 + i, name, { favorite: i % 2 === 0, artists: [ref("artist", 30 + (i % 5), ARTISTS[i % 5])] })),
  artist: ARTISTS.map((name, i) => item("artist", 30 + i, name, { favorite: i === 0 })),
  track: ["City Lights", "Slow Motion", "Window Seat", "Second Wind", "Northern Line", "Ten to Two", "Open Water", "Last Call", "Paper Planes", "Night Shift", "Carousel", "Undertow", "Silver Lining", "Daybreak"].map((name, i) =>
    item("track", 40 + i, name, { favorite: i % 4 === 0, artists: [ref("artist", 30 + (i % 5), ARTISTS[i % 5])], album: ref("album", 20 + (i % 6), ["Night Drive", "Blue Hours", "Field Notes", "Paper Moon", "Static Bloom", "Low Tide"][i % 6]) }),
  ),
  radio: ["Alpha Demo FM", "Beta Talk Radio", "Demo Jazz FM", "Zeta Radio Nord"].map((name, i) => item("radio", 60 + i, name, { favorite: i >= 2 })),
  audiobook: Array.from({ length: 35 }, (_, i) => item("audiobook", 100 + i, `Demo Book ${String(i + 1).padStart(2, "0")}`, { favorite: i === 3 })),
  podcast: [],
};
const providers = ["Demo Radio Eins", "Demo Radio Zwei", "Placeholder Jazz", "Beta Talk Radio", "Sample Radio Wien"].map((name, i) => ({ media_type: "radio", uri: `demo_radio://radio/${500 + i}`, name, version: "", image: i === 4 ? "http://192.0.2.10:8095/imageproxy?path=demo" : null, favorite: false, explicit: null }));
writeFileSync(new URL("library.json", dir), JSON.stringify(lib, null, 2) + "\n");
writeFileSync(new URL("provider-stations.json", dir), JSON.stringify(providers, null, 2) + "\n");
