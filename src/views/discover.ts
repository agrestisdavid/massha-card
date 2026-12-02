// Discovery shelves based on the Music Assistant library and available media types.

import { html, nothing, type TemplateResult } from "lit";
import { repeat } from "lit/directives/repeat.js";
import { errorDetail } from "../api/ma.ts";
import { ICONS } from "../components/icons.ts";
import { refreshMediaAvailability } from "../core/media-availability.ts";
import { t } from "../i18n/discover.ts";
import { DISCOVER_ROWS, type DiscoverRowId } from "./discover/model.ts";
import type { ShelfDef, ShelfState } from "./shelves/shelf.ts";
import { MasshaShelfView, REFRESH_ICON } from "./shelves/shelf-view.ts";

const TAG = "massha-discover";
const DISCOVER_ICON = "mdi:compass-outline";

export class MasshaDiscover extends MasshaShelfView {
  constructor() {
    super();
    this.store = this.createStore(DISCOVER_ROWS);
  }

  /**
   * Reloads every row and checks again what Music Assistant offers (radio, audiobooks): a
   * provider configured meanwhile shows up in the navigation and as the favorite radio row.
   */
  override refresh(): Promise<void> {
    if (this.api) void refreshMediaAvailability(this.api);
    return super.refresh();
  }

  /** Reloads the random rows only ("Shuffle" for all of them). */
  shuffleAll(): Promise<void> {
    return this.store.loadAll(this.store.all().filter((s) => s.def.random).map((s) => s.def.id));
  }

  protected override shelfLabel(def: ShelfDef): string {
    return t(this.hass, `row.${def.id as DiscoverRowId}`);
  }

  private statusText(states: readonly ShelfState[]): string {
    const hass = this.hass;
    if (this.store.loading) return t(hass, "loading");
    if (!this.store.settled) return "";
    if (states.some((s) => s.status === "error")) return t(hass, "status.partial");
    const count = states.filter((s) => s.items.length > 0).length;
    return count === 1 ? t(hass, "status.ready.one") : t(hass, "status.ready.other", { count });
  }

  private renderBody(states: readonly ShelfState[]): TemplateResult {
    const hass = this.hass;
    const settled = this.store.settled;
    if (settled && states.length > 0 && states.every((s) => s.status === "error")) {
      const first = states[0]!;
      return html`<div class="placeholder error" role="alert">
        <ha-icon icon=${ICONS.error}></ha-icon>
        <div class="title">${t(hass, "error.title")}</div>
        <div class="text" title=${first.error ?? nothing}>${errorDetail(hass, first.failure)}</div>
        <button class="text-btn retry-all" type="button" @click=${() => this.refresh()}>
          <ha-icon icon=${REFRESH_ICON}></ha-icon><span>${t(hass, "shelf.retry")}</span>
        </button>
      </div>`;
    }
    if (settled && states.every((s) => s.status === "ready" && s.items.length === 0)) {
      return html`<div class="placeholder empty">
        <ha-icon icon=${DISCOVER_ICON}></ha-icon>
        <div class="title">${t(hass, "empty.title")}</div>
        <div class="text">${t(hass, "empty.text")}</div>
      </div>`;
    }
    return html`${repeat(states, (s) => s.def.id, (s) => this.renderShelf(s))}`;
  }

  protected override render() {
    const hass = this.hass;
    const states = this.store.all();
    return html`<div class="root">
      ${this.renderHead(t(hass, "title"), t(hass, "refresh"))}
      <div class="scroll" aria-busy=${this.store.loading ? "true" : "false"}>${this.renderBody(states)}</div>
      <div class="visually-hidden" role="status">${this.statusText(states)}</div>
    </div>`;
  }
}

if (!customElements.get(TAG)) customElements.define(TAG, MasshaDiscover);

declare global {
  interface HTMLElementTagNameMap {
    "massha-discover": MasshaDiscover;
  }
}
