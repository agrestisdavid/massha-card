// Search filters, query keys, limits and result grouping.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { normalizeSearch } from "../../src/api/normalize.ts";
import {
  FILTERS,
  GROUP_ORDER,
  RecentSearches,
  ResultCache,
  allLimit,
  clampLimit,
  groupResults,
  hasMore,
  interimFor,
  isSearchable,
  keyId,
  listFor,
  nextLimit,
  normalizeQuery,
  previewSize,
  resultCount,
  sameList,
  searchParams,
  type ResultSet,
  type SearchKey,
} from "../../src/views/search/model.ts";
import { respond } from "./fixtures/results.ts";

const key = (over: Partial<SearchKey> = {}): SearchKey => ({ query: "test", filter: "all", libraryOnly: false, limit: 6, ...over });

describe("search model: query and limits", () => {
  it("normalizes the query and needs at least 2 characters", () => {
    assert.equal(normalizeQuery("  night   drive "), "night drive");
    assert.equal(isSearchable("a"), false);
    assert.equal(isSearchable(" a "), false);
    assert.equal(isSearchable("ab"), true);
    assert.equal(isSearchable(undefined), false);
  });

  it("groups show at most 5 rows and ask for one more", () => {
    assert.equal(previewSize(20), 5);
    assert.equal(allLimit(20), 6);
    assert.equal(previewSize(3), 3);
    assert.equal(allLimit(3), 4);
    assert.equal(clampLimit(undefined), 20);
    assert.equal(clampLimit(500), 100);
  });

  it("load more grows the limit up to 100", () => {
    assert.equal(nextLimit(20, 20), 40);
    assert.equal(nextLimit(90, 20), 100);
    assert.equal(nextLimit(100, 20), 100);
    assert.equal(hasMore(20, 20), true);
    assert.equal(hasMore(19, 20), false);
    assert.equal(hasMore(100, 100), false);
  });

  it("builds flat search parameters; a single filter sends its media type as a list", () => {
    assert.deepEqual(searchParams(key()), { query: "test", limit: 6, libraryOnly: false });
    assert.deepEqual(searchParams(key({ filter: "albums", limit: 20, libraryOnly: true })), {
      query: "test",
      limit: 20,
      libraryOnly: true,
      mediaTypes: ["album"],
    });
    assert.deepEqual(searchParams(key({ filter: "audiobooks" })).mediaTypes, ["audiobook"]);
  });

  it("filters and groups use the fixed order", () => {
    assert.deepEqual(FILTERS, ["all", "tracks", "artists", "albums", "playlists", "radio", "podcasts", "audiobooks"]);
    assert.deepEqual(GROUP_ORDER, FILTERS.slice(1));
  });
});

describe("search model: results", () => {
  const results = normalizeSearch(respond({ name: "test", limit: 6 }));

  it("groups in fixed order, drops empty groups, marks overflowing ones", () => {
    const groups = groupResults(results, 5);
    assert.deepEqual(
      groups.map((g) => [g.category, g.items.length, g.more]),
      [
        ["tracks", 5, true],
        ["artists", 3, false],
        ["albums", 2, false],
        ["radio", 1, false],
        ["audiobooks", 1, false],
      ],
    );
    assert.equal(resultCount({ key: key(), results }, 5), 12);
  });

  it("single lists are cut at the limit", () => {
    assert.equal(listFor(results, "tracks", 4).length, 4);
    assert.equal(resultCount({ key: key({ filter: "tracks", limit: 3 }), results }, 5), 3);
  });

  it("takes interim rows of a single filter from the 'All' answer of the same query", () => {
    const all: ResultSet = { key: key(), results };
    const interim = interimFor(all, key({ filter: "tracks", limit: 20 }));
    assert.ok(interim);
    assert.equal(interim.partial, true);
    assert.equal(interim.results.tracks.length, 6);
    assert.equal(interim.results.albums.length, 0);
    assert.equal(interimFor(all, key({ filter: "playlists", limit: 20 })), undefined, "nothing to show");
    assert.equal(interimFor(all, key({ query: "other", filter: "tracks" })), undefined, "other query");
    assert.equal(interimFor(all, key({ filter: "tracks", libraryOnly: true })), undefined, "other scope");
    assert.equal(interimFor(interim, key({ filter: "albums" })), undefined, "only from a full 'All' answer");
  });

  it("compares keys", () => {
    assert.equal(keyId(key()), keyId(key()));
    assert.notEqual(keyId(key()), keyId(key({ limit: 7 })));
    assert.equal(sameList(key({ filter: "tracks", limit: 20 }), key({ filter: "tracks", limit: 40 })), true);
    assert.equal(sameList(key({ filter: "tracks" }), key({ filter: "albums" })), false);
  });
});

describe("search model: cache and recent searches", () => {
  it("cache keeps the newest entries (LRU)", () => {
    const cache = new ResultCache(2);
    const set = (q: string): ResultSet => ({ key: key({ query: q }), results: normalizeSearch({}) });
    cache.set(set("aa"));
    cache.set(set("bb"));
    assert.ok(cache.get(key({ query: "aa" })), "touch aa");
    cache.set(set("cc"));
    assert.equal(cache.size, 2);
    assert.equal(cache.get(key({ query: "bb" })), undefined, "bb was the oldest");
    assert.ok(cache.get(key({ query: "aa" })));
    assert.ok(cache.get(key({ query: "cc" })));
  });

  it("recent searches: newest first, no duplicates, limited, memory only", () => {
    const recent = new RecentSearches(3);
    recent.add("a");
    recent.add(" night  drive ");
    recent.add("demo");
    recent.add("Night Drive");
    recent.add("blue");
    recent.add("jazz");
    assert.deepEqual(recent.list(), ["jazz", "blue", "Night Drive"]);
    recent.clear();
    assert.deepEqual(recent.list(), []);
  });
});
