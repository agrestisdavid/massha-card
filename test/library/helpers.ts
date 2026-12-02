// Shared helpers of the library tab tests (invented data only).

import "../helpers/dom.ts";
import { MaApi } from "../../src/api/ma.ts";
import { normalizeItem } from "../../src/api/normalize.ts";
import type { MediaItem, RawLibraryResponse, RawMediaItem } from "../../src/api/types.ts";
import { validateConfig } from "../../src/config.ts";
import "../../src/views/library.ts";
import type { MasshaLibrary } from "../../src/views/library.ts";
import type { CardContext, NotifyLevel } from "../../src/types.ts";
import { settle } from "../helpers/dom.ts";
import { CONFIG_ENTRY_ID, fakeHass, fixture, type FakeHass, type FakeHassOptions, type ServiceCall } from "../helpers/fixtures.ts";

export type Notes = [string, NotifyLevel | undefined][];

/** Invented library items: "Demo Album 1" … */
export function demoItems(mediaType: string, count: number): RawMediaItem[] {
  return Array.from({ length: count }, (_, i) => ({
    media_type: mediaType,
    uri: `library://${mediaType}/${1000 + i}`,
    name: `Demo ${mediaType} ${i + 1}`,
    favorite: i % 3 === 0,
  }));
}

/** get_library answered from the fixtures (or `pages`), paged by limit/offset. */
export function libraryResponder(pages: Partial<Record<string, RawMediaItem[]>> = {}) {
  return (call: ServiceCall): RawLibraryResponse => {
    const d = call.data ?? {};
    const type = String(d.media_type);
    const all = pages[type] ?? fixture<RawLibraryResponse>(`ma/library-${type}.json`).items;
    const offset = typeof d.offset === "number" ? d.offset : 0;
    const limit = typeof d.limit === "number" ? d.limit : 25;
    const filtered = all.filter((i) => (d.favorite === undefined || i.favorite === d.favorite) && (!d.search || i.name.toLowerCase().includes(String(d.search).toLowerCase())));
    return { items: filtered.slice(offset, offset + limit), limit, offset, order_by: String(d.order_by ?? "name"), media_type: type };
  };
}

/** Browse answered from the fixtures (library URIs and the provider artist "Demo Artist"). */
export function browseResponder(msg: { type: string; [key: string]: unknown }): unknown {
  const id = String(msg.media_content_id ?? "");
  if (id.startsWith("library://album/")) return fixture("ma/browse-album.json");
  if (id.startsWith("library://playlist/")) return fixture("ma/browse-playlist.json");
  if (id.startsWith("library://artist/")) return fixture("ma/browse-artist.json");
  const provider = fixture<{ media_content_id: string }>("ma/browse-artist-provider.json");
  if (id === provider.media_content_id) return provider;
  throw new Error(`Media not found: ${id}`);
}

export function libraryHass(options: FakeHassOptions = {}): FakeHass {
  return fakeHass({
    language: "de",
    ws: browseResponder,
    ...options,
    responses: { "music_assistant.get_library": libraryResponder(), ...options.responses },
  });
}

export function apiFor(getHass: () => FakeHass | undefined, notes: Notes = []): MaApi {
  return new MaApi({
    hass: getHass,
    configEntryId: () => CONFIG_ENTRY_ID,
    notify: (text, level) => notes.push([text, level]),
  });
}

export interface Mounted {
  el: MasshaLibrary;
  hass: FakeHass;
  notes: Notes;
  opened: unknown[];
}

/** Mounts <massha-library> with api, ctx and config like the card does. */
export async function mountLibrary(hass: FakeHass = libraryHass(), props: Partial<MasshaLibrary> = {}): Promise<Mounted> {
  const el = document.createElement("massha-library") as MasshaLibrary;
  const notes: Notes = [];
  const opened: unknown[] = [];
  const ctx: CardContext = {
    selectPlayer() {},
    openTab(tab, params) {
      opened.push([tab, params]);
    },
    notify(text, level) {
      notes.push([text, level]);
    },
  };
  Object.assign(
    el,
    {
      hass,
      api: apiFor(() => el.hass as FakeHass | undefined, notes),
      ctx,
      config: validateConfig({ type: "custom:massha-card" }),
      playerId: "media_player.living_room",
    },
    props,
  );
  document.body.append(el);
  await idle(el);
  return { el, hass, notes, opened };
}

/** Waits until pending loads and renders are done. */
export async function idle(el: MasshaLibrary): Promise<void> {
  for (let i = 0; i < 3; i++) {
    await settle(el);
    await new Promise((r) => setTimeout(r, 0));
  }
}

export function rows(el: MasshaLibrary, scope = ".overview"): MediaItem[] {
  return [...el.shadowRoot!.querySelectorAll(`${scope} massha-media-row`)].map((r) => (r as unknown as { item: MediaItem }).item);
}

export function libraryCalls(hass: FakeHass): Record<string, unknown>[] {
  return hass.calls.filter((c) => c.service === "get_library").map((c) => c.data!);
}

export function item(path: string, index: number, key = "items"): MediaItem {
  const data = fixture<Record<string, RawMediaItem[]>>(path);
  return normalizeItem(data[key]![index]!);
}

/** A promise with outside resolve/reject. */
export function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((ok, bad) => {
    resolve = ok;
    reject = bad;
  });
  return { promise, resolve, reject };
}

export function keydown(target: Element, key: string): void {
  target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, composed: true, cancelable: true }));
}
