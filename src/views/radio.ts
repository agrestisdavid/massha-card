// Library stations, provider suggestions and station search.

import { html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { live } from "lit/directives/live.js";
import { repeat } from "lit/directives/repeat.js";
import { errorDetail, errorMessage } from "../api/ma.ts";
import type { MediaItem } from "../api/types.ts";
import { ICONS } from "../components/icons.ts";
import { fieldStyles } from "../components/styles.ts";
import { debounce } from "../core/sequencer.ts";
import { t as td } from "../i18n/discover.ts";
import { t } from "../i18n/radio.ts";
import type { ShelfDef, ShelfState } from "./shelves/shelf.ts";
import { MasshaShelfView, REFRESH_ICON } from "./shelves/shelf-view.ts";
import { RADIO_DEBOUNCE_MS, RADIO_SHELVES, StationSearch, isSearchable, normalizeQuery, type RadioShelfId } from "./radio/model.ts";
import { radioStyles } from "./radio/styles.ts";

const TAG = "massha-radio";
const RADIO_ICON = "mdi:radio";

function coarsePointer(): boolean {
  return typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
}

export class MasshaRadio extends MasshaShelfView {
  static override properties = {
    ...MasshaShelfView.properties,
    _query: { state: true },
  };

  /** Text in the search field (as typed). */
  declare _query: string;
  readonly search = new StationSearch();
  /** A debounced search is scheduled. */
  private pending = false;
  /** A scheduled search was dropped on disconnect: run it on reconnect. */
  private dirty = false;
  private readonly debounced = debounce(() => {
    this.pending = false;
    void this.runSearch();
  }, RADIO_DEBOUNCE_MS);

  constructor() {
    super();
    this._query = "";
    this.store = this.createStore(RADIO_SHELVES);
  }

  /** The search field (first control below the head). */
  override focus(options?: FocusOptions): void {
    const input = this.input;
    if (input) input.focus(options);
    else super.focus(options);
  }

  /** Reloads the shelves and, while the field holds a query, the search. */
  override refresh(): Promise<void> {
    if (isSearchable(this._query)) this.setQuery(this._query, true);
    return super.refresh();
  }

  /** Sets the query like typing; `immediate` searches without the debounce (like Enter). */
  setQuery(query: string, immediate = false): void {
    this._query = query;
    if (!isSearchable(query)) {
      this.debounced.cancel();
      this.pending = false;
      this.search.clear();
      this.requestUpdate();
      return;
    }
    if (immediate) {
      this.debounced.cancel();
      this.pending = false;
      void this.runSearch();
      return;
    }
    this.pending = true;
    this.debounced();
  }

  private runSearch(): Promise<boolean> {
    return this.search.run(this.api, this._query, () => this.requestUpdate());
  }

  override connectedCallback(): void {
    super.connectedCallback();
    if (this.dirty) {
      this.dirty = false;
      if (isSearchable(this._query)) void this.runSearch();
    }
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    // No timers while hidden: a scheduled search runs when the view comes back.
    if (this.pending) {
      this.debounced.cancel();
      this.pending = false;
      this.dirty = true;
    }
  }

  protected override shouldUpdate(changed: PropertyValues<this>): boolean {
    if (changed.has("_query" as keyof MasshaRadio)) return true;
    return super.shouldUpdate(changed);
  }

  private get input(): HTMLInputElement | null {
    return this.renderRoot?.querySelector<HTMLInputElement>("input") ?? null;
  }

  protected override shelfLabel(def: ShelfDef): string {
    return t(this.hass, `row.${def.id as RadioShelfId}`);
  }

  /* ---------------------------------------------------------------- */
  /* Events                                                            */
  /* ---------------------------------------------------------------- */

  private onInput(ev: Event): void {
    this.setQuery((ev.target as HTMLInputElement).value);
  }

  private onKeyDown(ev: KeyboardEvent): void {
    if (ev.isComposing) return;
    if (ev.key === "Enter") {
      ev.preventDefault();
      if (!isSearchable(this._query)) return;
      this.setQuery(this._query, true);
      if (coarsePointer()) this.input?.blur();
    } else if (ev.key === "Escape" && this._query) {
      ev.preventDefault();
      ev.stopPropagation();
      this.setQuery("");
    }
  }

  private onClear(): void {
    this.setQuery("");
    this.input?.focus();
  }

  private onFieldClick(ev: MouseEvent): void {
    if ((ev.target as Element | null)?.closest?.("button")) return;
    this.input?.focus();
  }

  /* ---------------------------------------------------------------- */
  /* Rendering                                                         */
  /* ---------------------------------------------------------------- */

  private renderField(): TemplateResult {
    const hass = this.hass;
    return html`<div class="top" role="search">
      <div class="field" @click=${this.onFieldClick}>
        <ha-icon class="lead" icon=${ICONS.search}></ha-icon>
        <input
          type="search"
          .value=${live(this._query)}
          placeholder=${t(hass, "search.placeholder")}
          aria-label=${t(hass, "search.label")}
          autocomplete="off"
          autocapitalize="off"
          spellcheck="false"
          enterkeyhint="search"
          @input=${this.onInput}
          @keydown=${this.onKeyDown}
        />
        ${this._query
          ? html`<button class="icon-btn secondary clear" type="button" aria-label=${t(hass, "search.clear")} @click=${this.onClear}>
              <ha-icon icon=${ICONS.close}></ha-icon>
            </button>`
          : nothing}
      </div>
    </div>`;
  }

  private renderResults(): TemplateResult {
    const hass = this.hass;
    const search = this.search;
    const shown = search.shown;
    const query = shown?.query ?? normalizeQuery(this._query);
    let body: TemplateResult;
    if (search.status === "error") {
      body = html`<div class="placeholder error" role="alert">
        <ha-icon icon=${ICONS.error}></ha-icon>
        <div class="title">${t(hass, "search.error")}</div>
        <div class="text" title=${errorMessage(search.failure)}>${errorDetail(hass, search.failure)}</div>
        <button class="text-btn retry-search" type="button" @click=${() => this.setQuery(this._query, true)}>
          <ha-icon icon=${REFRESH_ICON}></ha-icon><span>${td(hass, "shelf.retry")}</span>
        </button>
      </div>`;
    } else if (!shown) {
      body = html`<div class="sk-list" aria-hidden="true">
        ${Array.from({ length: 6 }, () => html`<div class="sk-row">
          <div class="sk-cover"></div>
          <div class="sk-lines"><div class="sk-line"></div></div>
        </div>`)}
      </div>`;
    } else if (shown.items.length === 0) {
      body = html`<div class="placeholder empty">
        <ha-icon icon=${RADIO_ICON}></ha-icon>
        <div class="text">${t(hass, "search.empty", { query })}</div>
      </div>`;
    } else {
      body = html`<div class="results" role="list" aria-label=${t(hass, "search.results", { query })}>
        ${repeat(
          shown.items,
          (item: MediaItem) => item.uri,
          (item) => html`<massha-media-row .item=${item} .hass=${this.rowHass} tap-action="play"></massha-media-row>`,
        )}
      </div>`;
    }
    const busy = this.pending || search.status === "loading";
    return html`<section class="search-results" role="group" aria-labelledby="results-head" aria-busy=${busy ? "true" : "false"}>
      <div class="shelf-head"><h3 id="results-head">${t(hass, "search.results", { query })}</h3></div>
      ${body}
    </section>`;
  }

  private suggestionItems(mine: ShelfState, suggestions: ShelfState): MediaItem[] {
    const own = new Set(mine.items.map((i) => i.uri));
    const names = new Set(mine.items.map((i) => i.name.toLowerCase()));
    return suggestions.items.filter((i) => !own.has(i.uri) && !names.has(i.name.toLowerCase()));
  }

  private renderShelves(): TemplateResult {
    const hass = this.hass;
    const mine = this.store.get("mine");
    const suggestions = this.store.get("suggestions");
    const settled = this.store.settled;
    const extra = this.suggestionItems(mine, suggestions);
    if (settled && mine.status === "error" && (suggestions.status === "error" || extra.length === 0)) {
      return html`<div class="placeholder error" role="alert">
        <ha-icon icon=${ICONS.error}></ha-icon>
        <div class="title">${t(hass, "error.title")}</div>
        <div class="text" title=${mine.error ?? nothing}>${errorDetail(hass, mine.failure)}</div>
        <button class="text-btn retry-all" type="button" @click=${() => this.refresh()}>
          <ha-icon icon=${REFRESH_ICON}></ha-icon><span>${td(hass, "shelf.retry")}</span>
        </button>
      </div>`;
    }
    if (settled && mine.items.length === 0 && extra.length === 0) {
      return html`<div class="placeholder empty">
        <ha-icon icon=${RADIO_ICON}></ha-icon>
        <div class="title">${t(hass, "empty.title")}</div>
        <div class="text">${t(hass, "empty.text")}</div>
      </div>`;
    }
    const note = mine.status === "ready" && mine.items.length === 0 ? html`<p class="note">${t(hass, "mine.empty")}</p>` : undefined;
    return html`${this.renderShelf(mine, note ? { note } : {})}
    ${extra.length > 0
      ? html`<section class="shelf shelf-suggestions view-grid" data-shelf="suggestions" role="group" aria-labelledby="shelf-suggestions">
          <div class="shelf-head"><h3 id="shelf-suggestions">${this.shelfLabel(suggestions.def)}</h3></div>
          ${this.renderTileList(suggestions, true, extra)}
        </section>`
      : nothing}`;
  }

  private statusText(): string {
    const hass = this.hass;
    if (isSearchable(this._query)) {
      const search = this.search;
      if (this.pending || search.status === "loading") return t(hass, "search.loading");
      if (search.status === "error") return t(hass, "search.error");
      const count = search.shown?.items.length ?? 0;
      if (search.status !== "ready") return "";
      return count === 1 ? t(hass, "search.count.one") : t(hass, "search.count.other", { count });
    }
    if (this.store.loading) return t(hass, "loading");
    if (!this.store.settled) return "";
    if (this.store.all().some((s) => s.status === "error")) return t(hass, "status.partial");
    const count = this.store.get("mine").items.length;
    return count === 1 ? t(hass, "count.one") : t(hass, "count.other", { count });
  }

  protected override render() {
    const hass = this.hass;
    const searching = isSearchable(this._query);
    return html`<div class="root">
      ${this.renderHead(t(hass, "title"), t(hass, "refresh"))} ${this.renderField()}
      <div class="scroll" aria-busy=${this.store.loading ? "true" : "false"}>${searching ? this.renderResults() : this.renderShelves()}</div>
      <div class="visually-hidden" role="status">${this.statusText()}</div>
    </div>`;
  }

  static override styles = [...MasshaShelfView.styles, fieldStyles, radioStyles];
}

if (!customElements.get(TAG)) customElements.define(TAG, MasshaRadio);

declare global {
  interface HTMLElementTagNameMap {
    "massha-radio": MasshaRadio;
  }
}
