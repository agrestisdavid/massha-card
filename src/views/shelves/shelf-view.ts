// Base view for independently loading shelves, including retry, paging and keyboard navigation.

import { html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { repeat } from "lit/directives/repeat.js";
import { errorDetail, errorMessage } from "../../api/ma.ts";
import type { MediaItem } from "../../api/types.ts";
import { ICONS } from "../../components/icons.ts";
import "../../components/media-row.ts";
import { MasshaPanel } from "../../components/panel.ts";
import { scrollRow, scrollRowStyles } from "../../components/scroll-row.ts";
import { collectionStyles, iconButtonStyles, placeholderStyles, skeletonStyles, textButtonStyles, visuallyHidden } from "../../components/styles.ts";
import { getMediaAvailability, onMediaAvailability, peekMediaAvailability, type MediaAvailability } from "../../core/media-availability.ts";
import { t } from "../../i18n/discover.ts";
import { collectionHassRelevant, rowHassFor } from "../collection-updates.ts";
import type { HomeAssistant } from "../../types.ts";
import "../../components/media-tile.ts";
import { skeletonRows } from "../../components/skeletons.ts";
import { TileFocus } from "../../components/tile-focus.ts";
import { ShelfStore, shelfDisplay, type ShelfDef, type ShelfState } from "./shelf.ts";
import { shelfStyles } from "./styles.ts";

const SKELETON_TILES = 8;
const SKELETON_TRACKS = 4;
const SKELETON_GRID = 8;

const SHUFFLE_ICON = "mdi:shuffle-variant";
export const REFRESH_ICON = "mdi:refresh";

export class MasshaShelfView extends MasshaPanel {
  /** Created by the subclass in its constructor (see createStore()). */
  store!: ShelfStore;
  /** Last known answer of the availability probe (for shelves with `needs`). */
  protected availability: MediaAvailability | undefined;
  /** Roving tab stop per tile row or grid (index of the tile). */
  private readonly tileFocus = new TileFocus();
  protected started = false;
  /** hass of rows and tiles: kept until the language changes (they read only the language). */
  protected rowHass: HomeAssistant | undefined;
  private stopAvailability: (() => void) | undefined;
  private availabilityApi: unknown;
  /** After "Load more" or a retry: focus this tile of this shelf once it rendered. */
  private focusTile: { id: string; index: number } | undefined;

  /** Creates the store; call from the subclass constructor. */
  protected createStore(defs: readonly ShelfDef[]): ShelfStore {
    return new ShelfStore(
      {
        api: () => this.api,
        changed: () => this.requestUpdate(),
        active: (def) => this.shelfActive(def),
      },
      defs,
    );
  }

  /** Shelves with `needs` take part only when Music Assistant offers that. */
  protected shelfActive(def: ShelfDef): boolean {
    if (!def.needs) return true;
    return this.availability?.[def.needs] === true;
  }

  /** Reloads every shelf in use (the refresh button). */
  refresh(): Promise<void> {
    this.started = true;
    return this.store.loadAll();
  }

  /** The first tab stop of the view: the refresh button. */
  override focus(options?: FocusOptions): void {
    const target = this.renderRoot?.querySelector<HTMLElement>(".refresh");
    if (target) target.focus(options);
    else super.focus(options);
  }

  /* ---------------------------------------------------------------- */
  /* Lifecycle                                                         */
  /* ---------------------------------------------------------------- */

  override connectedCallback(): void {
    super.connectedCallback();
    this.watchAvailability();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.stopAvailability?.();
    this.stopAvailability = undefined;
    this.availabilityApi = undefined;
  }

  /** Follows the availability of radio/audiobooks when a shelf depends on it. */
  private watchAvailability(): void {
    if (!this.isConnected || !this.api || !this.store?.defs.some((d) => d.needs)) return;
    if (this.availabilityApi === this.api) return;
    this.stopAvailability?.();
    const api = this.api;
    this.availabilityApi = api;
    this.availability = peekMediaAvailability(api);
    this.stopAvailability = onMediaAvailability(api, (value) => this.onAvailability(value));
    void getMediaAvailability(api).then((value) => {
      if (this.availabilityApi === api) this.onAvailability(value);
    });
  }

  private onAvailability(value: MediaAvailability): void {
    const before = this.availability;
    this.availability = value;
    if (before?.radio === value.radio && before?.audiobooks === value.audiobooks) return;
    // Newly offered shelves load now (when the view already started).
    if (this.started) {
      const fresh = this.store.all().filter((s) => s.status === "idle").map((s) => s.def.id);
      if (fresh.length) void this.store.loadAll(fresh);
    }
    this.availabilityChanged(value);
    this.requestUpdate();
  }

  /** Hook for subclasses (e.g. radio suggestions). */
  protected availabilityChanged(_value: MediaAvailability): void {}

  protected override shouldUpdate(changed: PropertyValues<this>): boolean {
    if (!this.hasUpdated || !changed.has("hass") || changed.size > 1) return true;
    return collectionHassRelevant(changed.get("hass"), this.hass);
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    this.rowHass = rowHassFor(this.rowHass, this.hass);
    if (changed.has("api")) this.watchAvailability();
    if (!this.api || !this.hass) return;
    if (!this.started) {
      this.started = true;
      this.start();
      return;
    }
    // Config entry not resolvable before the registry arrived: retry those shelves once it changes.
    const previous = changed.get("hass");
    if (previous && previous.entities !== this.hass.entities) this.retryNotSetUp();
  }

  /** First load (subclasses may add more). */
  protected start(): void {
    void this.store.loadAll();
  }

  protected retryNotSetUp(): void {
    for (const state of this.store.all()) {
      if (state.status === "error" && state.errorCode !== "service") void this.store.load(state.def.id);
    }
  }

  protected override updated(changed: PropertyValues<this>): void {
    super.updated(changed);
    const target = this.focusTile;
    if (!target) return;
    const state = this.store.get(target.id);
    if (state.status === "loading" || state.loadingMore) return;
    this.focusTile = undefined;
    const section = this.renderRoot.querySelector(`[data-shelf="${target.id}"]`);
    if (!section) return;
    const tiles = [...section.querySelectorAll("massha-media-tile")];
    if (tiles.length > 0) {
      const index = Math.min(target.index, tiles.length - 1);
      this.tileFocus.select(target.id, index, tiles);
      tiles[index]!.focus();
      return;
    }
    const row = section.querySelector<HTMLElement>("massha-media-row");
    if (row) row.focus();
    else section.querySelector<HTMLElement>(".retry, .more")?.focus();
  }

  /* ---------------------------------------------------------------- */
  /* Actions                                                           */
  /* ---------------------------------------------------------------- */

  protected showAll(def: ShelfDef): void {
    if (!def.showAll) return;
    const { mediaType, favorite, orderBy } = def.showAll;
    const filter: Record<string, unknown> = { mediaType };
    if (favorite !== undefined) filter.favorite = favorite;
    if (orderBy !== undefined) filter.orderBy = orderBy;
    this.ctx?.openTab("library", { filter });
  }

  protected shuffle(def: ShelfDef): void {
    const state = this.store.get(def.id);
    if (state.status === "loading") return;
    this.tileFocus.reset(def.id);
    void this.store.load(def.id);
  }

  /** True when `el` has the focus inside this view. */
  protected hasFocus(el: EventTarget | null): boolean {
    const root = this.renderRoot as ShadowRoot | undefined;
    return Boolean(el && root && root.activeElement === el);
  }

  protected retry(def: ShelfDef, ev: Event): void {
    if (this.hasFocus(ev.currentTarget)) this.focusTile = { id: def.id, index: 0 };
    void this.store.load(def.id);
  }

  protected loadMore(def: ShelfDef, ev: Event): void {
    const state = this.store.get(def.id);
    if (state.loadingMore) return;
    if (this.hasFocus(ev.currentTarget)) this.focusTile = { id: def.id, index: state.items.length };
    void this.store.loadMore(def.id);
  }

  /* ---------------------------------------------------------------- */
  /* Rendering                                                         */
  /* ---------------------------------------------------------------- */

  /** Name of a shelf (subclass). */
  protected shelfLabel(def: ShelfDef): string {
    return def.id;
  }

  protected renderTileList(state: ShelfState, grid: boolean, items: readonly MediaItem[] = state.items, label = this.shelfLabel(state.def)): TemplateResult {
    const id = state.def.id;
    const active = this.tileFocus.index(id, items.length);
    const list = html`<div
      class=${grid ? "grid" : "tiles scroll-x"}
      role="list"
      aria-label=${label}
      aria-busy=${state.status === "loading" || state.loadingMore ? "true" : "false"}
      @keydown=${(ev: KeyboardEvent) => this.tileFocus.keyDown(ev, id, grid)}
      @focusin=${(ev: FocusEvent) => this.tileFocus.focusIn(ev, id)}
    >
      ${repeat(
        items,
        (item) => item.uri,
        (item, index) => html`<massha-media-tile .item=${item} .hass=${this.rowHass} .focusable=${index === active}></massha-media-tile>`,
      )}
    </div>`;
    // A row scrolls sideways without a visible scrollbar, with arrows for the mouse like the
    // favorites (components/scroll-row.ts); a grid wraps.
    return grid ? list : scrollRow(list, "tile-row");
  }

  protected renderTracks(state: ShelfState, label = this.shelfLabel(state.def)): TemplateResult {
    return scrollRow(
      html`<div class="tracks scroll-x" role="list" aria-label=${label} aria-busy=${state.status === "loading" ? "true" : "false"}>
        ${repeat(
          state.items,
          (item: MediaItem) => item.uri,
          (item) => html`<massha-media-row .item=${item} .hass=${this.rowHass} tap-action="auto"></massha-media-row>`,
        )}
      </div>`,
      "track-row",
    );
  }

  protected renderSkeleton(def: ShelfDef): TemplateResult {
    if (def.view === "tracks") {
      return html`<div class="sk-tracks" aria-hidden="true">
        ${skeletonRows(SKELETON_TRACKS * 3)}
      </div>`;
    }
    const grid = def.view === "grid";
    return html`<div class=${grid ? "sk-grid" : "sk-tiles"} aria-hidden="true">
      ${Array.from({ length: grid ? SKELETON_GRID : SKELETON_TILES }, () => html`<div class="sk-tile">
        <div class="sk-art"></div>
        <div class="sk-line"></div>
        <div class="sk-line short"></div>
      </div>`)}
    </div>`;
  }

  protected renderShelfError(state: ShelfState): TemplateResult {
    const hass = this.hass;
    const label = this.shelfLabel(state.def);
    return html`<div class="shelf-error">
      <ha-icon icon=${ICONS.error}></ha-icon>
      <span class="msg" title=${state.error ?? nothing}>${t(hass, "shelf.error")} ${errorDetail(hass, state.failure)}</span>
      <button
        class="text-btn quiet retry"
        type="button"
        aria-label=${t(hass, "shelf.retry.label", { row: label })}
        @click=${(ev: Event) => this.retry(state.def, ev)}
      >
        <ha-icon icon=${REFRESH_ICON}></ha-icon><span>${t(hass, "shelf.retry")}</span>
      </button>
    </div>`;
  }

  protected renderMore(state: ShelfState): TemplateResult | typeof nothing {
    if (!state.def.paged || (!state.hasMore && state.moreFailure === undefined)) return nothing;
    const hass = this.hass;
    const label = this.shelfLabel(state.def);
    return html`<div class="more-row">
      ${state.moreFailure !== undefined
        ? html`<span class="msg" role="alert" title=${errorMessage(state.moreFailure)}
            >${t(hass, "shelf.more.error", { message: errorDetail(hass, state.moreFailure) })}</span
          >`
        : nothing}
      ${state.hasMore
        ? html`<button
            class="text-btn more"
            type="button"
            aria-label=${t(hass, "shelf.more.label", { row: label })}
            aria-disabled=${state.loadingMore ? "true" : "false"}
            @click=${(ev: Event) => this.loadMore(state.def, ev)}
          >
            <span>${state.loadingMore ? t(hass, "shelf.more.loading") : t(hass, "shelf.more")}</span>
          </button>`
        : nothing}
    </div>`;
  }

  /** Buttons at the end of the shelf head: shuffle and "Show all". */
  protected renderShelfActions(state: ShelfState, label: string): TemplateResult {
    const hass = this.hass;
    const def = state.def;
    const busy = state.status === "loading";
    return html`<div class="shelf-actions">
      ${def.random
        ? html`<button
            class="head-btn shuffle"
            type="button"
            aria-label=${t(hass, "shelf.shuffle.label", { row: label })}
            aria-disabled=${busy ? "true" : "false"}
            @click=${() => this.shuffle(def)}
          >
            <ha-icon icon=${SHUFFLE_ICON}></ha-icon><span class="label">${t(hass, "shelf.shuffle")}</span>
          </button>`
        : nothing}
      ${def.showAll
        ? html`<button
            class="head-btn show-all"
            type="button"
            aria-label=${t(hass, "shelf.show_all.label", { row: label })}
            @click=${() => this.showAll(def)}
          >
            <span>${t(hass, "shelf.show_all")}</span><ha-icon icon=${ICONS.open}></ha-icon>
          </button>`
        : nothing}
    </div>`;
  }

  /** Body of a shelf with items (subclasses may wrap it). */
  protected renderShelfBody(state: ShelfState): TemplateResult {
    const view = state.def.view;
    if (view === "tracks") return this.renderTracks(state);
    return html`${this.renderTileList(state, view === "grid")}${this.renderMore(state)}`;
  }

  /** One shelf: heading, actions and body; nothing when it is empty. */
  protected renderShelf(state: ShelfState, options: { note?: TemplateResult } = {}): TemplateResult | typeof nothing {
    const display = shelfDisplay(state);
    if (display === "hidden" && !options.note) return nothing;
    const def = state.def;
    const label = this.shelfLabel(def);
    const headingId = `shelf-${def.id}`;
    let body: TemplateResult | typeof nothing;
    if (display === "skeleton") body = this.renderSkeleton(def);
    else if (display === "error") body = this.renderShelfError(state);
    else if (display === "items") body = this.renderShelfBody(state);
    else body = options.note ?? nothing;
    return html`<section class="shelf shelf-${def.id} view-${def.view}" data-shelf=${def.id} role="group" aria-labelledby=${headingId}>
      <div class="shelf-head">
        <h3 id=${headingId}>${label}</h3>
        ${display === "items" ? this.renderShelfActions(state, label) : nothing}
      </div>
      ${body}
    </section>`;
  }

  /** Head of the view: title and refresh. */
  protected renderHead(title: string, refreshLabel: string): TemplateResult {
    return html`<div class="head">
      <h2>${title}</h2>
      <button
        class="icon-btn secondary refresh"
        type="button"
        aria-label=${refreshLabel}
        aria-disabled=${this.store.loading ? "true" : "false"}
        @click=${() => {
          if (!this.store.loading) void this.refresh();
        }}
      >
        <ha-icon icon=${REFRESH_ICON}></ha-icon>
      </button>
    </div>`;
  }

  static override styles = [iconButtonStyles, textButtonStyles, placeholderStyles, skeletonStyles, visuallyHidden, scrollRowStyles, collectionStyles, shelfStyles];
}
