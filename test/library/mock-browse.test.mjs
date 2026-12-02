// The preview mock answers browse for provider URIs as HA's MA browse does: provider
// albums/playlists list their tracks, provider artists their catalog albums.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { createMockHass } from "../../dev/mock-hass.js";

const read = (p) => JSON.parse(readFileSync(new URL(`../fixtures/${p}`, import.meta.url), "utf8"));
const fx = {
  states: read("hass/states.json"),
  entities: read("hass/entities.json"),
  devices: read("hass/devices.json"),
  meta: read("meta.json"),
  search: read("ma/search.json"),
  queue: read("ma/queue.json"),
  browseAlbum: read("ma/browse-album.json"),
  browsePlaylist: read("ma/browse-playlist.json"),
  browseArtist: read("ma/browse-artist.json"),
  browseArtistProvider: read("ma/browse-artist-provider.json"),
  library: {},
};

const browse = (mock, id, type) =>
  mock.hass.callWS({ type: "media_player/browse_media", entity_id: "media_player.kitchen", media_content_id: id, media_content_type: type });

describe("dev mock hass: provider browse", () => {
  it("provider album and playlist return their tracks under the requested id", async () => {
    const mock = createMockHass(fx, { latency: 0 });
    const album = await browse(mock, "apple_music://album/200001", "album");
    assert.equal(album.media_content_id, "apple_music://album/200001");
    assert.ok(album.children.length > 0);
    const playlist = await browse(mock, "apple_music--demo1234://playlist/pl.demo0001", "playlist");
    assert.equal(playlist.media_class, "playlist");
    assert.ok(playlist.children.length > 0);
  });

  it("provider artist returns the catalog fixture, other provider artists their search albums", async () => {
    const mock = createMockHass(fx, { latency: 0 });
    const demo = await browse(mock, "apple_music://artist/100001", "artist");
    assert.equal(demo.children.length, 3);
    const lorem = await browse(mock, "apple_music://artist/100003", "artist");
    assert.deepEqual(
      lorem.children.map((c) => [c.title, c.media_content_id]),
      [["Lorem Ipsum Trio - Field Notes", "apple_music://album/200003"]],
    );
    await assert.rejects(browse(mock, "apple_music://artist/999", "artist"), /Media not found/);
    await assert.rejects(browse(mock, "apple_music://track/300001", "track"), /Media not found/);
  });

  it("works without the provider fixture (older preview fixture sets)", async () => {
    const { browseArtistProvider: _unused, ...older } = fx;
    const mock = createMockHass(older, { latency: 0 });
    const demo = await browse(mock, "apple_music://artist/100001", "artist");
    assert.deepEqual(demo.children.map((c) => c.media_content_id), ["apple_music://album/200001"]);
  });
});
