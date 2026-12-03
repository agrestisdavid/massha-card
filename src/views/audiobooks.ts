// Audiobook shelves for recent listening and the paged library.

import { html, nothing, type TemplateResult } from "lit";
import { errorDetail } from "../api/ma.ts";
import { ICONS } from "../components/icons.ts";
import { t as td } from "../i18n/discover.ts";
import { t, tp } from "../i18n/audiobooks.ts";
import { formatNumber } from "../i18n/index.ts";
import { AUDIOBOOK_SHELVES, type AudiobookShelfId } from "./audiobooks/model.ts";
import type { ShelfDef } from "./shelves/shelf.ts";
import { MasshaShelfView, REFRESH_ICON } from "./shelves/shelf-view.ts";

const TAG = "massha-audiobooks";
const AUDIOBOOK_ICON = "mdi:book-open-page-variant";

export class MasshaAudiobooks extends MasshaShelfView {
  constructor() {
    super();
    this.store = this.createStore(AUDIOBOOK_SHELVES);
  }

  protected override shelfLabel(def: ShelfDef): string {
    return t(this.hass, `row.${def.id as AudiobookShelfId}`);
  }

  private statusText(): string {
    const hass = this.hass;
    if (this.store.loading) return t(hass, "loading");
    if (!this.store.settled) return "";
    if (this.store.all().some((s) => s.status === "error")) return t(hass, "status.partial");
    const all = this.store.get("all");
    const count = all.items.length;
    // A lower bound: there is at least one further item, but the display still says N+.
    if (all.hasMore) return tp(hass, "count", count + 1, `${formatNumber(hass, count)}+`);
    return tp(hass, "count", count);
  }

  private renderBody(): TemplateResult {
    const hass = this.hass;
    const states = this.store.all();
    const settled = this.store.settled;
    if (settled && states.every((s) => s.status === "error")) {
      const first = states[0]!;
      return html`<div class="placeholder error" role="alert">
        <ha-icon icon=${ICONS.error}></ha-icon>
        <div class="title">${t(hass, "error.title")}</div>
        <div class="text" title=${first.error ?? nothing}>${errorDetail(hass, first.failure)}</div>
        <button class="text-btn retry-all" type="button" @click=${() => this.refresh()}>
          <ha-icon icon=${REFRESH_ICON}></ha-icon><span>${td(hass, "shelf.retry")}</span>
        </button>
      </div>`;
    }
    if (settled && states.every((s) => s.status !== "error" && s.items.length === 0)) {
      return html`<div class="placeholder empty">
        <ha-icon icon=${AUDIOBOOK_ICON}></ha-icon>
        <div class="title">${t(hass, "empty.title")}</div>
        <div class="text">${t(hass, "empty.text")}</div>
      </div>`;
    }
    return html`${states.map((s) => this.renderShelf(s))}`;
  }

  protected override render() {
    const hass = this.hass;
    return html`<div class="root">
      ${this.renderHead(t(hass, "title"), t(hass, "refresh"))}
      <div class="scroll" aria-busy=${this.store.loading ? "true" : "false"}>${this.renderBody()}</div>
      <div class="visually-hidden" role="status">${this.statusText()}</div>
    </div>`;
  }
}

if (!customElements.get(TAG)) customElements.define(TAG, MasshaAudiobooks);

declare global {
  interface HTMLElementTagNameMap {
    "massha-audiobooks": MasshaAudiobooks;
  }
}
