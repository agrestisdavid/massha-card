// Favorites grouped by media type, with horizontal tile rows and a track list.

import { skeletonRows } from "../components/skeletons.ts";
import { html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { repeat } from "lit/directives/repeat.js";
import { errorDetail } from "../api/ma.ts";
import type { MediaItem } from "../api/types.ts";
import { ICONS } from "../components/icons.ts";
import "../components/media-row.ts";
import { MasshaPanel } from "../components/panel.ts";
import { scrollRow, scrollRowStyles } from "../components/scroll-row.ts";
import { collectionStyles, iconButtonStyles, placeholderStyles, skeletonStyles, textButtonStyles, visuallyHidden } from "../components/styles.ts";
import { collectionHassRelevant, rowHassFor } from "./collection-updates.ts";
import { inSentence, t as tc } from "../i18n/common.ts";
import { t } from "../i18n/favorites.ts";
import type { LibraryCategory } from "./library/model.ts";
import type { HomeAssistant } from "../types.ts";
import { FavoritesStore, groupDisplay, type GroupState } from "./favorites/model.ts";
import { favoritesStyles } from "./favorites/styles.ts";
import "../components/media-tile.ts";
import { TileFocus } from "../components/tile-focus.ts";

const TAG = "massha-favorites";

const SKELETON_TILES = 6;
const SKELETON_ROWS = 4;

export class MasshaFavorites extends MasshaPanel {
  readonly store: FavoritesStore;
  /** Roving tab stop per tile row (index of the tile). */
  private readonly tileFocus = new TileFocus();
  private started = false;
  /** hass of rows and tiles: kept until the language changes (they read only the language). */
  private rowHass: HomeAssistant | undefined;

  constructor() {
    super();
    this.store = new FavoritesStore({
      api: () => this.api,
      changed: () => this.requestUpdate(),
    });
  }

  /** Reloads every group (the refresh button). */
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
  /* Update cycle                                                      */
  /* ---------------------------------------------------------------- */

  protected override shouldUpdate(changed: PropertyValues<this>): boolean {
    if (!this.hasUpdated || !changed.has("hass") || changed.size > 1) return true;
    return collectionHassRelevant(changed.get("hass"), this.hass);
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    this.rowHass = rowHassFor(this.rowHass, this.hass);
    if (!this.api || !this.hass) return;
    if (!this.started) {
      this.started = true;
      void this.store.loadAll();
      return;
    }
    // Config entry not resolvable before the registry arrived: retry those groups once it changes.
    const previous = changed.get("hass");
    if (previous && previous.entities !== this.hass.entities) {
      for (const state of this.store.all()) {
        if (state.status === "error" && state.errorCode !== "service") void this.store.load(state.group.mediaType);
      }
    }
  }

  /* ---------------------------------------------------------------- */
  /* Actions                                                           */
  /* ---------------------------------------------------------------- */

  private showAll(mediaType: LibraryCategory): void {
    this.ctx?.openTab("library", { filter: { mediaType, favorite: true } });
  }

  /* ---------------------------------------------------------------- */
  /* Rendering                                                         */
  /* ---------------------------------------------------------------- */

  private groupLabel(state: GroupState): string {
    return tc(this.hass, state.group.label);
  }

  private renderTiles(state: GroupState): TemplateResult {
    const mediaType = state.group.mediaType;
    const items = state.items;
    const active = this.tileFocus.index(mediaType, items.length);
    // The row has no visible scrollbar: it scrolls with touch, trackpad, Shift+wheel and the
    // arrow keys (roving focus). Pointer devices get two small arrow buttons at the edges, only
    // for the mouse (components/scroll-row.ts, shared with the shelf views).
    return scrollRow(
      html`<div
        class="tiles scroll-x"
        role="list"
        aria-label=${this.groupLabel(state)}
        aria-busy=${state.status === "loading" ? "true" : "false"}
        @keydown=${(ev: KeyboardEvent) => this.tileFocus.keyDown(ev, mediaType)}
        @focusin=${(ev: FocusEvent) => this.tileFocus.focusIn(ev, mediaType)}
      >
        ${repeat(
          items,
          (item) => item.uri,
          (item, index) => html`<massha-media-tile .item=${item} .hass=${this.rowHass} .focusable=${index === active}></massha-media-tile>`,
        )}
      </div>`,
      "tile-row",
    );
  }

  private renderList(state: GroupState): TemplateResult {
    return html`<div
      class="list"
      role="list"
      aria-label=${this.groupLabel(state)}
      aria-busy=${state.status === "loading" ? "true" : "false"}
    >
      ${repeat(
        state.items,
        (item: MediaItem) => item.uri,
        (item) => html`<massha-media-row .item=${item} .hass=${this.rowHass} tap-action="auto"></massha-media-row>`,
      )}
    </div>`;
  }

  private renderSkeleton(state: GroupState): TemplateResult {
    if (state.group.view === "list") {
      return html`<div class="sk-list" aria-hidden="true">
        ${skeletonRows(SKELETON_ROWS)}
      </div>`;
    }
    const round = state.group.mediaType === "artist";
    return html`<div class="sk-tiles" aria-hidden="true">
      ${Array.from({ length: SKELETON_TILES }, () => html`<div class="sk-tile ${round ? "round" : ""}">
        <div class="sk-art"></div>
        <div class="sk-line"></div>
        <div class="sk-line short"></div>
      </div>`)}
    </div>`;
  }

  private renderGroupError(state: GroupState): TemplateResult {
    const hass = this.hass;
    const label = this.groupLabel(state);
    return html`<div class="group-error">
      <ha-icon icon=${ICONS.error}></ha-icon>
      <span class="msg" title=${state.error ?? nothing}>${t(hass, "error.group")} ${errorDetail(hass, state.failure)}</span>
      <button
        class="text-btn quiet retry"
        type="button"
        aria-label=${t(hass, "retry.group", { type: label })}
        @click=${() => this.store.load(state.group.mediaType)}
      >
        <ha-icon icon="mdi:refresh"></ha-icon><span>${t(hass, "retry")}</span>
      </button>
    </div>`;
  }

  private renderGroup(state: GroupState): TemplateResult | typeof nothing {
    const display = groupDisplay(state);
    if (display === "hidden") return nothing;
    const hass = this.hass;
    const mediaType = state.group.mediaType;
    const label = this.groupLabel(state);
    const id = `fav-${mediaType}`;
    let body: TemplateResult;
    if (display === "skeleton") body = this.renderSkeleton(state);
    else if (display === "error") body = this.renderGroupError(state);
    else body = state.group.view === "list" ? this.renderList(state) : this.renderTiles(state);
    return html`<section class="group ${mediaType}" role="group" aria-labelledby=${id}>
      <div class="group-head">
        <h3 id=${id}>${label}</h3>
        ${display === "items"
          ? html`<button
              class="show-all"
              type="button"
              aria-label=${t(hass, "show_all.label", { type: inSentence(hass, label) })}
              @click=${() => this.showAll(mediaType)}
            >
              <span>${t(hass, "show_all")}</span><ha-icon icon=${ICONS.open}></ha-icon>
            </button>`
          : nothing}
      </div>
      ${body}
    </section>`;
  }

  private statusText(states: readonly GroupState[]): string {
    const hass = this.hass;
    if (this.store.loading) return t(hass, "loading");
    if (!this.store.settled) return "";
    if (states.some((s) => s.status === "error")) return t(hass, "status.partial");
    const count = states.reduce((sum, s) => sum + s.items.length, 0);
    return count === 1 ? t(hass, "count.one") : t(hass, "count.other", { count });
  }

  private renderBody(states: readonly GroupState[]): TemplateResult {
    const hass = this.hass;
    const settled = this.store.settled;
    if (settled && states.every((s) => s.status === "error")) {
      const first = states[0]!;
      return html`<div class="placeholder error" role="alert">
        <ha-icon icon=${ICONS.error}></ha-icon>
        <div class="title">${t(hass, "error.title")}</div>
        <div class="text" title=${first.error ?? nothing}>${errorDetail(hass, first.failure)}</div>
        <button class="text-btn retry-all" type="button" @click=${() => this.refresh()}>
          <ha-icon icon="mdi:refresh"></ha-icon><span>${t(hass, "retry")}</span>
        </button>
      </div>`;
    }
    if (settled && states.every((s) => s.status === "ready" && s.items.length === 0)) {
      return html`<div class="placeholder empty">
        <ha-icon icon="mdi:heart-outline"></ha-icon>
        <div class="title">${t(hass, "empty.title")}</div>
        <div class="text">${t(hass, "empty.text")}</div>
      </div>`;
    }
    return html`${repeat(states, (s) => s.group.mediaType, (s) => this.renderGroup(s))}`;
  }

  protected override render() {
    const hass = this.hass;
    const states = this.store.all();
    return html`<div class="root">
      <div class="head">
        <h2>${t(hass, "title")}</h2>
        <button
          class="icon-btn secondary refresh"
          type="button"
          aria-label=${t(hass, "refresh")}
          aria-disabled=${this.store.loading ? "true" : "false"}
          @click=${() => {
            if (!this.store.loading) void this.refresh();
          }}
        >
          <ha-icon icon="mdi:refresh"></ha-icon>
        </button>
      </div>
      <div class="scroll" aria-busy=${this.store.loading ? "true" : "false"}>${this.renderBody(states)}</div>
      <div class="visually-hidden" role="status">${this.statusText(states)}</div>
    </div>`;
  }

  static override styles = [iconButtonStyles, textButtonStyles, placeholderStyles, skeletonStyles, visuallyHidden, scrollRowStyles, collectionStyles, favoritesStyles];
}

if (!customElements.get(TAG)) customElements.define(TAG, MasshaFavorites);

declare global {
  interface HTMLElementTagNameMap {
    "massha-favorites": MasshaFavorites;
  }
}
