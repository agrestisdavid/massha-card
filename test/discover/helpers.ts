// Shared helpers of the discover, radio and audiobooks tests (invented data only).

import "../helpers/dom.ts";
import type { RawLibraryResponse, RawMediaItem, RawSearchResponse } from "../../src/api/types.ts";
import type { MasshaMediaTile } from "../../src/components/media-tile.ts";
import { $, settle } from "../helpers/dom.ts";
import { fixture, type ServiceCall } from "../helpers/fixtures.ts";
import { flush, mount, type Mounted, type MountOptions, type Panel } from "../helpers/panel-setup.ts";

/** Invented library: `demoLibrary()` items per media type (fixtures/library.json). */
export function demoLibrary(): Record<string, RawMediaItem[]> {
  return fixture<Record<string, RawMediaItem[]>>("../discover/fixtures/library.json");
}

/** Invented provider stations (search only). */
export function providerStations(): RawMediaItem[] {
  return fixture<RawMediaItem[]>("../discover/fixtures/provider-stations.json");
}

export function emptySearch(): RawSearchResponse {
  return { artists: [], albums: [], tracks: [], playlists: [], radio: [], audiobooks: [], podcasts: [] };
}

/** Orders that the responder reverses (to see that order_by is passed on). */
const REVERSED = new Set(["last_played_desc", "play_count_desc", "timestamp_added_desc", "sort_name_desc", "name_desc"]);

/**
 * get_library answered from `library`: favorite filter, limit/offset; `*_desc` orders reverse
 * the list, `random` rotates it by the number of earlier random calls (a new mix each time).
 */
export function libraryResponder(library: Partial<Record<string, RawMediaItem[]>> = demoLibrary()) {
  let randomCalls = 0;
  return (call: ServiceCall): RawLibraryResponse => {
    const d = call.data ?? {};
    const type = String(d.media_type);
    let items = [...(library[type] ?? [])];
    if (d.favorite === true) items = items.filter((i) => i.favorite);
    const order = String(d.order_by ?? "name");
    if (REVERSED.has(order)) items.reverse();
    if (order === "random" || order === "random_play_count") {
      const shift = randomCalls++ % Math.max(1, items.length);
      items = [...items.slice(shift), ...items.slice(0, shift)];
    }
    const offset = typeof d.offset === "number" ? d.offset : 0;
    const limit = typeof d.limit === "number" ? d.limit : 25;
    return { items: items.slice(offset, offset + limit), limit, offset, order_by: order, media_type: type };
  };
}

/** search answered from library and provider items by substring of the name. */
export function searchResponder(library: Partial<Record<string, RawMediaItem[]>> = demoLibrary(), providers: RawMediaItem[] = providerStations()) {
  return (call: ServiceCall): RawSearchResponse => {
    const d = call.data ?? {};
    const q = String(d.name ?? "").toLowerCase();
    const types = (d.media_type as string[] | undefined) ?? [];
    const limit = typeof d.limit === "number" ? d.limit : 20;
    const result = emptySearch();
    const match = (items: RawMediaItem[]) => items.filter((i) => i.name.toLowerCase().includes(q)).slice(0, limit);
    if (types.includes("radio")) result.radio = match([...(library.radio ?? []), ...providers]);
    if (types.includes("audiobook")) result.audiobooks = match(library.audiobook ?? []);
    return result;
  };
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

export function timeoutError(): Error {
  return Object.assign(new Error("Music Assistant timed out"), { code: "timeout" });
}

export interface ShelfPanel extends Panel {
  shadowRoot: ShadowRoot | null;
  requestUpdate(): void;
}

/** Mounts a view with a recording hass (library and search responders by default). */
export async function mountView<E extends ShelfPanel>(tag: string, options: MountOptions = {}): Promise<Mounted<E>> {
  const m = await mount<E>(tag, {
    ...options,
    responses: { "music_assistant.get_library": libraryResponder(), "music_assistant.search": searchResponder(), ...options.responses },
  });
  await idle(m.el);
  return m;
}

/** Waits until pending loads and renders are done. */
export async function idle(el: Panel): Promise<void> {
  for (let i = 0; i < 4; i++) {
    await flush(el);
    await settle(el);
  }
}

/** Waits without timers (for tests with mocked setTimeout). */
export async function microIdle(el: Panel): Promise<void> {
  for (let i = 0; i < 8; i++) await flush(el);
}

/** Headings of the shown shelves. */
export function headings(el: Element): string[] {
  return [...el.shadowRoot!.querySelectorAll("section.shelf h3")].map((h) => h.textContent!.trim());
}

export function shelf(el: Element, id: string): HTMLElement {
  return $(el, `section[data-shelf="${id}"]`);
}

export function tiles(el: Element, id: string): MasshaMediaTile[] {
  return [...shelf(el, id).querySelectorAll<MasshaMediaTile>("massha-media-tile")];
}

export function tileNames(el: Element, id: string): string[] {
  return tiles(el, id).map((t) => t.item!.name);
}

export function rowNames(el: Element, scope: string): string[] {
  return [...el.shadowRoot!.querySelectorAll(`${scope} massha-media-row`)].map((r) => (r as unknown as { item: { name: string } }).item.name);
}

export function tileButton(tile: Element, cls = "main"): HTMLButtonElement {
  return tile.shadowRoot!.querySelector<HTMLButtonElement>(`.${cls}`)!;
}

/** Data of get_library calls (shelves; the availability probe has no order_by). */
export function libraryCalls(m: Mounted<Panel>): Record<string, unknown>[] {
  return m.calls("music_assistant.get_library").map((c) => c.data!).filter((d) => d.order_by !== undefined);
}

export function searchCalls(m: Mounted<Panel>): Record<string, unknown>[] {
  return m.calls("music_assistant.search").map((c) => c.data!);
}

export function status(el: Element): string {
  return $(el, ".root > [role=status]").textContent!.trim();
}

export function key(target: Element, k: string, init: KeyboardEventInit = {}): void {
  target.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, composed: true, cancelable: true, ...init }));
}

/** Presses `k` on the focused element inside the focused tile. */
export function pressInTile(el: Element, k: string): void {
  const tile = el.shadowRoot!.activeElement as HTMLElement;
  key(tile.shadowRoot!.activeElement ?? tile, k);
}
