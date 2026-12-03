// Search field, category filters, recent queries and grouped media results.

import { html, nothing, type PropertyValues } from "lit";
import { skeletonRows } from "../components/skeletons.ts";
import { live } from "lit/directives/live.js";
import { repeat } from "lit/directives/repeat.js";
import { MaApiError, errorDetail, rawError, type MaApiErrorCode } from "../api/ma.ts";
import type { MediaItem, SearchCategory, SearchResults } from "../api/types.ts";
import { MENU_EVENT, OPEN_EVENT, PLAY_EVENT } from "../components/events.ts";
import "../components/chip-row.ts";
import { ICONS } from "../components/icons.ts";
import { MasshaPanel } from "../components/panel.ts";
import { uniqueKeys } from "../core/keys.ts";
import { LatestOnly, debounce, type SequencedResult } from "../core/sequencer.ts";
import { t as tc } from "../i18n/common.ts";
import { languageOf } from "../i18n/index.ts";
import { t, tp } from "../i18n/search.ts";
import type { HomeAssistant } from "../types.ts";
import {
  DEBOUNCE_MS,
  FILTERS,
  MIN_QUERY_LENGTH,
  ResultCache,
  allLimit,
  clampLimit,
  groupResults,
  hasMore,
  interimFor,
  isSearchable,
  listFor,
  nextLimit,
  normalizeQuery,
  previewSize,
  resultCount,
  sameKey,
  sameList,
  searchParams,
  sessionRecent,
  type ResultSet,
  type SearchFilter,
  type SearchKey,
} from "./search/model.ts";
import { searchStyles } from "./search/styles.ts";

const TAG = "massha-search";

const ICON_NO_RESULTS = "mdi:magnify-close";
const ICON_RECENT = "mdi:history";
const ICON_RETRY = "mdi:refresh";
const SKELETON_ROWS = 5;

interface SearchError {
  code: MaApiErrorCode;
  /** Raw message (title only). */
  message: string;
  /** The error itself, for errorDetail(). */
  failure: unknown;
}

function toSearchError(err: unknown): SearchError {
  return { code: err instanceof MaApiError ? err.code : "service", message: rawError(err), failure: err };
}

/** Touch devices: do not pop up the keyboard over existing results. */
function coarsePointer(): boolean {
  return typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
}

function focusVisible(el: Element): boolean {
  try {
    return el.matches(":focus-visible");
  } catch {
    return false;
  }
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(() => resolve());
    else setTimeout(resolve, 16);
  });
}

export class MasshaSearch extends MasshaPanel {
  static override properties = {
    ...MasshaPanel.properties,
    _query: { state: true },
    _filter: { state: true },
    _libraryOnly: { state: true },
    _shown: { state: true },
    _inflight: { state: true },
    _pending: { state: true },
    _error: { state: true },
    _recent: { state: true },
    _status: { state: true },
  };

  /** Text in the search field (as typed). */
  declare _query: string;
  declare _filter: SearchFilter;
  declare _libraryOnly: boolean;
  /** Result set on screen (may belong to an older query while a newer one loads). */
  declare _shown: ResultSet | undefined;
  /** Request currently running (newest only). */
  declare _inflight: SearchKey | undefined;
  /** A debounced search is scheduled. */
  declare _pending: boolean;
  /** Error of the newest request. */
  declare _error: SearchError | undefined;
  declare _recent: string[];
  /** Text of the polite live region. */
  declare _status: string;

  private readonly latest = new LatestOnly();
  private readonly cache = new ResultCache();
  private readonly debounced = debounce(() => {
    this._pending = false;
    void this.runSearch();
  }, DEBOUNCE_MS);
  /** Limit of the single-filter list; 0 = the configured search_limit. */
  private listLimit = 0;
  /** A debounced search was dropped on disconnect; run it on reconnect. */
  private dirty = false;
  /** Hass handed to the rows: only replaced when the language changes. */
  private rowHass: HomeAssistant | undefined;
  /** The card this tab lives in (to tell a tab switch from the card being re-attached). */
  private hostCard: Element | undefined;
  private detachedWithHost = false;
  private scroller: HTMLElement | undefined;
  private savedScrollTop = 0;
  /** "Load more" had the focus; move it to the first new row afterwards. */
  private focusAfterMore: number | undefined;
  /** "Show all" had the focus; move it to the pressed filter chip afterwards. */
  private focusChip = false;
  private topObserver: ResizeObserver | undefined;

  constructor() {
    super();
    this._query = "";
    this._filter = "all";
    this._libraryOnly = false;
    this._shown = undefined;
    this._inflight = undefined;
    this._pending = false;
    this._error = undefined;
    this._recent = sessionRecent.list();
    this._status = "";
    // Interacting with a result keeps its query among the recent searches. The events
    // continue to the card, which plays, opens or shows the menu.
    const remember = () => this.remember();
    this.addEventListener(PLAY_EVENT, remember);
    this.addEventListener(OPEN_EVENT, remember);
    this.addEventListener(MENU_EVENT, remember);
  }

  /* ---------------------------------------------------------------- */
  /* Public helpers (tests, preview)                                   */
  /* ---------------------------------------------------------------- */

  /** Current text of the search field. */
  get query(): string {
    return this._query;
  }

  get filter(): SearchFilter {
    return this._filter;
  }

  get libraryOnly(): boolean {
    return this._libraryOnly;
  }

  /** Sets the query like typing; `immediate` searches without the debounce (like Enter). */
  setQuery(query: string, immediate = false): void {
    this.applyQuery(query, immediate);
  }

  setFilter(filter: SearchFilter): void {
    if (filter === this._filter) return;
    this._filter = filter;
    this.listLimit = 0;
    this.focusAfterMore = undefined;
    this.scrollToTop();
    if (isSearchable(this._query)) void this.runSearch();
  }

  setLibraryOnly(value: boolean): void {
    if (value === this._libraryOnly) return;
    this._libraryOnly = value;
    this.listLimit = 0;
    this.focusAfterMore = undefined;
    if (isSearchable(this._query)) void this.runSearch();
  }

  /** Empties the field, the results and any pending request. */
  clear(): void {
    this.applyQuery("", true);
  }

  /** Focuses the search field. */
  override focus(options?: FocusOptions): void {
    this.input?.focus(options);
  }

  /* ---------------------------------------------------------------- */
  /* Lifecycle                                                         */
  /* ---------------------------------------------------------------- */

  override connectedCallback(): void {
    super.connectedCallback();
    const root = this.getRootNode();
    const host = root instanceof ShadowRoot ? root.host : undefined;
    const reattached = this.detachedWithHost;
    this.detachedWithHost = false;
    this.hostCard = host;
    // The user opened the tab when the card had rendered before and was not just
    // re-attached as a whole (e.g. a dashboard view switch). Not on the first load.
    const openedByUser = Boolean(host) && !reattached && (host as { hasUpdated?: unknown }).hasUpdated === true;

    this.scroller = this.parentElement ?? undefined;
    this.scroller?.addEventListener("scroll", this.onScroll, { passive: true });
    if (this.hasUpdated || openedByUser) void this.restoreScroll(this.savedScrollTop);

    if (this.dirty) {
      this.dirty = false;
      void this.runSearch();
    }
    if (openedByUser) void this.focusOnOpen();
    if (this.hasUpdated) this.observeTop();
  }

  protected override firstUpdated(): void {
    this.observeTop();
  }

  /** Keeps --massha-scroll-margin-top at the height of the sticky area. */
  private observeTop(): void {
    const top = this.renderRoot.querySelector<HTMLElement>(".top");
    if (!top || typeof ResizeObserver !== "function") return;
    this.topObserver?.disconnect();
    this.topObserver = new ResizeObserver(() => {
      this.style.setProperty("--massha-scroll-margin-top", `${Math.ceil(top.offsetHeight) + 8}px`);
    });
    this.topObserver.observe(top);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.detachedWithHost = this.hostCard ? !this.hostCard.isConnected : false;
    this.scroller?.removeEventListener("scroll", this.onScroll);
    this.scroller = undefined;
    this.topObserver?.disconnect();
    this.topObserver = undefined;
    // No timers while hidden: a scheduled search runs again when the tab comes back.
    if (this._pending) {
      this.debounced.cancel();
      this._pending = false;
      this.dirty = true;
    }
  }

  protected override shouldUpdate(changed: PropertyValues<this>): boolean {
    if (!this.hasUpdated) return true;
    for (const key of changed.keys()) {
      if (key === "hass") {
        const previous = changed.get("hass") as HomeAssistant | undefined;
        if (languageOf(previous) !== languageOf(this.hass)) return true;
        continue;
      }
      // Search does not depend on the player; the card decides when playing.
      if (key === "playerId" || key === "api" || key === "ctx" || key === "params") continue;
      return true;
    }
    return false;
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (!this.rowHass || (changed.has("hass") && languageOf(this.rowHass) !== languageOf(this.hass))) {
      this.rowHass = this.hass;
    }
  }

  protected override updated(): void {
    if (this.focusChip) {
      this.focusChip = false;
      this.renderRoot.querySelector<HTMLElement>(".chips .chip[aria-pressed=true]")?.focus();
    }
    if (this.focusAfterMore === undefined || this._inflight) return;
    const index = this.focusAfterMore;
    this.focusAfterMore = undefined;
    const rows = this.renderRoot.querySelectorAll("massha-media-row");
    const target = rows[index] ?? rows[rows.length - 1];
    if (!target) return;
    // The row delegates its focus to its main button.
    void target.updateComplete.then(() => target.focus());
  }

  private get input(): HTMLInputElement | null {
    return this.renderRoot?.querySelector<HTMLInputElement>("input") ?? null;
  }

  private get searchLimit(): number {
    return clampLimit(this.config?.search_limit);
  }

  private readonly onScroll = (): void => {
    if (!this.scroller) return;
    this.savedScrollTop = this.scroller.scrollTop;
    // Attribute only (no re-render): shows a thin line under the sticky field.
    this.toggleAttribute("scrolled", this.savedScrollTop > 0);
  };

  private async restoreScroll(top: number): Promise<void> {
    await this.updateComplete;
    await nextFrame();
    if (this.scroller && this.isConnected) this.scroller.scrollTop = top;
  }

  private scrollToTop(): void {
    if (this.scroller && this.scroller.scrollTop > 0) this.scroller.scrollTop = 0;
    this.savedScrollTop = 0;
    this.toggleAttribute("scrolled", false);
  }

  private async focusOnOpen(): Promise<void> {
    await this.updateComplete;
    await nextFrame();
    if (!this.isConnected) return;
    const root = this.getRootNode() as Document | ShadowRoot;
    const active = root.activeElement;
    // Keyboard users moving through a tab list keep their focus there.
    if (active && active.getAttribute("role") === "tab" && focusVisible(active)) return;
    if (this._query && coarsePointer()) return;
    this.input?.focus({ preventScroll: true });
  }

  /* ---------------------------------------------------------------- */
  /* Searching                                                         */
  /* ---------------------------------------------------------------- */

  private currentKey(): SearchKey {
    const filter = this._filter;
    const limit = filter === "all" ? allLimit(this.searchLimit) : this.listLimit || this.searchLimit;
    return { query: normalizeQuery(this._query), filter, libraryOnly: this._libraryOnly, limit };
  }

  private applyQuery(value: string, immediate: boolean): void {
    if (normalizeQuery(value) !== normalizeQuery(this._query)) {
      this.listLimit = 0;
      this.focusAfterMore = undefined;
    }
    this._query = value;
    if (!isSearchable(value)) {
      this.debounced.cancel();
      this.latest.cancel();
      this.dirty = false;
      this._pending = false;
      this._inflight = undefined;
      this._shown = undefined;
      this._error = undefined;
      this._status = "";
      return;
    }
    if (immediate) {
      void this.runSearch();
      return;
    }
    if (!this._error && sameKey(this._shown?.key, this.currentKey()) && !this._shown?.partial) {
      // Only whitespace changed: the shown results still answer the query.
      this.debounced.cancel();
      this._pending = false;
      return;
    }
    this._pending = true;
    this.debounced();
  }

  /** Runs the search for the current field/filter state now. */
  async runSearch(options: { force?: boolean } = {}): Promise<void> {
    this.debounced.cancel();
    this._pending = false;
    this.dirty = false;
    const key = this.currentKey();
    if (key.query.length < MIN_QUERY_LENGTH) return;
    if (!options.force) {
      if (sameKey(this._inflight, key)) return;
      const cached = this.cache.get(key);
      if (cached) {
        this.latest.cancel();
        this._inflight = undefined;
        this._error = undefined;
        this.show(cached);
        return;
      }
    }
    const api = this.api;
    if (!api) return;
    const interim = interimFor(this._shown, key);
    if (interim) this._shown = interim;
    this._inflight = key;
    let outcome: SequencedResult<SearchResults>;
    try {
      outcome = await this.latest.run(() => api.search(searchParams(key)));
    } catch (err) {
      this._inflight = undefined;
      this.focusAfterMore = undefined;
      this._error = toSearchError(err);
      this._status = `${t(this.hass, "error.title")}: ${errorDetail(this.hass, err)}`;
      return;
    }
    if (outcome.stale) return;
    this._inflight = undefined;
    const set: ResultSet = { key, results: outcome.value };
    this.cache.set(set);
    this._error = undefined;
    this.show(set);
  }

  private show(set: ResultSet): void {
    this._shown = set;
    const preview = previewSize(this.searchLimit);
    const groups = set.key.filter === "all" ? groupResults(set.results, preview) : undefined;
    if (groups && groups.length > 1) {
      this._status = t(this.hass, "status.groups", { count: groups.length });
      return;
    }
    const count = groups ? (groups[0]?.items.length ?? 0) : resultCount(set, preview);
    this._status = count === 0 ? t(this.hass, "status.no_results") : tp(this.hass, "status.results", count);
  }

  private loadMore(): void {
    const shown = this._shown;
    if (!shown || shown.key.filter === "all" || this._inflight) return;
    const active = this.renderRoot.querySelector(".more");
    this.focusAfterMore = active && this.shadowRoot?.activeElement === active ? resultCount(shown, 0) : undefined;
    this.listLimit = nextLimit(shown.key.limit, this.searchLimit);
    void this.runSearch();
  }

  /** "Show all" of a group: the filter, with the focus on its chip when the button had it. */
  private showAll(category: SearchFilter, ev: Event): void {
    this.focusChip = this.shadowRoot?.activeElement === ev.currentTarget;
    this.setFilter(category);
  }

  private retry(): void {
    void this.runSearch({ force: true });
  }

  /** Adds the current query to the recent searches of this session. */
  private remember(term: string = this._query): void {
    if (!isSearchable(term)) return;
    sessionRecent.add(term);
    this._recent = sessionRecent.list();
  }

  /* ---------------------------------------------------------------- */
  /* Events                                                            */
  /* ---------------------------------------------------------------- */

  private onInput(ev: Event): void {
    this.applyQuery((ev.target as HTMLInputElement).value, false);
  }

  private onKeyDown(ev: KeyboardEvent): void {
    if (ev.isComposing) return;
    if (ev.key === "Enter") {
      ev.preventDefault();
      if (!isSearchable(this._query)) return;
      this.remember();
      void this.runSearch();
      // On touch devices the keyboard would cover the results.
      if (coarsePointer()) this.input?.blur();
    } else if (ev.key === "Escape" && this._query) {
      ev.preventDefault();
      ev.stopPropagation();
      this.clear();
    }
  }

  private onClearClick(): void {
    this.clear();
    this.input?.focus();
  }

  private onFieldClick(ev: MouseEvent): void {
    if ((ev.target as Element | null)?.closest?.("button")) return;
    this.input?.focus();
  }

  private searchRecent(term: string): void {
    this.applyQuery(term, true);
    this.remember(term);
  }

  /* ---------------------------------------------------------------- */
  /* Rendering                                                         */
  /* ---------------------------------------------------------------- */

  protected override render() {
    const hass = this.hass;
    const busy = this._pending || Boolean(this._inflight);
    return html`
      <h2 class="visually-hidden">${tc(hass, "tab.search")}</h2>
      <div class="top" role="search">
        <div class="field" @click=${this.onFieldClick}>
          <ha-icon class="lead" icon=${ICONS.search}></ha-icon>
          <input
            type="search"
            .value=${live(this._query)}
            placeholder=${t(hass, "field.placeholder")}
            aria-label=${t(hass, "field.label")}
            autocomplete="off"
            autocapitalize="off"
            spellcheck="false"
            enterkeyhint="search"
            @input=${this.onInput}
            @keydown=${this.onKeyDown}
          />
          ${this._query
            ? html`<button class="icon-btn secondary clear" type="button" aria-label=${t(hass, "field.clear")} @click=${this.onClearClick}>
                <ha-icon icon=${ICONS.close}></ha-icon>
              </button>`
            : nothing}
        </div>
        <div class="filters">
          <massha-chip-row class="chips" role="group" aria-label=${t(hass, "filters.label")}>
            ${FILTERS.map(
              (filter) => html`<button
                class="chip"
                type="button"
                aria-pressed=${filter === this._filter ? "true" : "false"}
                @click=${() => this.setFilter(filter)}
              >
                <span class="chip-pill">${tc(hass, `types.${filter}`)}</span>
              </button>`,
            )}
          </massha-chip-row>
          <button
            class="lib"
            type="button"
            role="switch"
            aria-checked=${this._libraryOnly ? "true" : "false"}
            @click=${() => this.setLibraryOnly(!this._libraryOnly)}
          >
            <span class="switch" aria-hidden="true"><span class="knob"></span></span>
            <span class="lib-label">${t(hass, "library_only")}</span>
          </button>
        </div>
        <div class="progress ${busy ? "active" : ""}" aria-hidden="true"></div>
      </div>
      <div class="content" aria-busy=${busy ? "true" : "false"}>${this.renderContent(busy)}</div>
      <div class="visually-hidden" role="status" aria-live="polite">${this._status}</div>
    `;
  }

  private renderContent(busy: boolean) {
    if (!isSearchable(this._query)) return this.renderIdle();
    const error = this._error;
    if (error && error.code !== "service") return this.renderSetupError(error);
    const shown = this._shown;
    if (shown) return html`${error ? this.renderBanner(error) : nothing}${this.renderResults(shown)}`;
    if (error && !busy) return this.renderError(error);
    return this.renderSkeleton();
  }

  private renderIdle() {
    const hass = this.hass;
    const oneChar = normalizeQuery(this._query).length > 0;
    const recent = this._recent;
    return html`<div class="placeholder state idle">
      <ha-icon class="state-icon" icon=${ICONS.search}></ha-icon>
      <div class="title">${t(hass, "idle.title")}</div>
      <div class="text">${oneChar ? t(hass, "idle.min_chars") : t(hass, "idle.text")}</div>
      ${recent.length
        ? html`<div class="recent">
            <div class="recent-title" id="recent-title">${t(hass, "recent.title")}</div>
            <massha-chip-row class="recent-chips" wrap role="group" aria-labelledby="recent-title">
              ${recent.map(
                (term) => html`<button
                  class="chip recent-chip"
                  type="button"
                  aria-label=${t(hass, "recent.search", { query: term })}
                  @click=${() => this.searchRecent(term)}
                >
                  <span class="chip-pill"><ha-icon icon=${ICON_RECENT}></ha-icon><span class="pill-text">${term}</span></span>
                </button>`,
              )}
            </massha-chip-row>
          </div>`
        : nothing}
    </div>`;
  }

  /** Rows keyed by URI (repeated URIs numbered), so a changed answer moves rows instead of refilling them. */
  private renderRows(items: readonly MediaItem[]) {
    const keys = uniqueKeys(items.map((item) => item.uri));
    return repeat(items, (_item, index) => keys[index], (item) => this.renderRow(item));
  }

  private renderRow(item: MediaItem) {
    return html`<massha-media-row .item=${item} .hass=${this.rowHass} tap-action="auto"></massha-media-row>`;
  }

  private renderResults(shown: ResultSet) {
    const hass = this.hass;
    const key = shown.key;
    if (key.filter === "all") {
      const groups = groupResults(shown.results, previewSize(this.searchLimit));
      if (groups.length === 0) return this.renderNoResults(key);
      return repeat(groups, (group) => group.category, (group) => {
        const label = tc(hass, `types.${group.category}`);
        return html`<div class="group" role="group" aria-labelledby="group-${group.category}">
          <div class="group-head">
            <h3 id="group-${group.category}">${label}</h3>
            ${group.more
              ? html`<button
                  class="show-all"
                  type="button"
                  aria-label=${t(hass, "show_all.label", { type: label })}
                  @click=${(ev: Event) => this.showAll(group.category, ev)}
                >
                  <span>${t(hass, "show_all")}</span><ha-icon icon=${ICONS.open}></ha-icon>
                </button>`
              : nothing}
          </div>
          <div class="list" role="list">${this.renderRows(group.items)}</div>
        </div>`;
      });
    }
    const category: SearchCategory = key.filter;
    const items = listFor(shown.results, category, key.limit);
    if (items.length === 0) return this.renderNoResults(key);
    const loadingMore = sameList(this._inflight, key) && (this._inflight?.limit ?? 0) > key.limit;
    const more = loadingMore || (!shown.partial && hasMore(items.length, key.limit));
    return html`<div class="list" role="list" aria-label=${tc(hass, `types.${category}`)}>
        ${this.renderRows(items)}
      </div>
      ${more
        ? html`<div class="more-wrap">
            <button class="text-btn more" type="button" aria-disabled=${loadingMore ? "true" : "false"} @click=${this.loadMore}>
              ${loadingMore ? t(hass, "loading_more") : t(hass, "load_more")}
            </button>
          </div>`
        : nothing}`;
  }

  private renderNoResults(key: SearchKey) {
    const hass = this.hass;
    return html`<div class="placeholder state">
      <ha-icon class="state-icon" icon=${ICON_NO_RESULTS}></ha-icon>
      <div class="title">${t(hass, "no_results.title", { query: key.query })}</div>
      <div class="text">${key.libraryOnly ? t(hass, "no_results.library_text") : t(hass, "no_results.text")}</div>
      ${key.libraryOnly || key.filter !== "all"
        ? html`<div class="actions">
            ${key.libraryOnly
              ? html`<button class="text-btn everywhere" type="button" @click=${() => this.setLibraryOnly(false)}>
                  ${t(hass, "no_results.search_everywhere")}
                </button>`
              : nothing}
            ${key.filter !== "all"
              ? html`<button class="text-btn all-categories" type="button" @click=${() => this.setFilter("all")}>
                  ${t(hass, "no_results.all_categories")}
                </button>`
              : nothing}
          </div>`
        : nothing}
    </div>`;
  }

  /** Missing config entry or no connection: results cannot come, explain instead. */
  private renderSetupError(error: SearchError) {
    const hass = this.hass;
    const noEntry = error.code === "no_config_entry";
    return html`<div class="placeholder state warning setup" role="alert">
      <ha-icon class="state-icon" icon=${ICONS.warning}></ha-icon>
      <div class="title">${noEntry ? t(hass, "error.no_config_entry.title") : tc(hass, "guard.no_hass")}</div>
      ${noEntry ? html`<div class="text">${t(hass, "error.no_config_entry.text")}</div>` : nothing}
      <div class="actions">
        <button class="text-btn retry" type="button" @click=${this.retry}>
          <ha-icon icon=${ICON_RETRY}></ha-icon><span>${t(hass, "error.retry")}</span>
        </button>
      </div>
    </div>`;
  }

  /** Service error without earlier results. */
  private renderError(error: SearchError) {
    const hass = this.hass;
    return html`<div class="placeholder state error" role="alert">
      <ha-icon class="state-icon" icon=${ICONS.error}></ha-icon>
      <div class="title">${t(hass, "error.title")}</div>
      <div class="text" title=${error.message || nothing}>${errorDetail(hass, error.failure)}</div>
      <div class="actions">
        <button class="text-btn retry" type="button" @click=${this.retry}>
          <ha-icon icon=${ICON_RETRY}></ha-icon><span>${t(hass, "error.retry")}</span>
        </button>
      </div>
    </div>`;
  }

  /** Service error while earlier results stay visible. */
  private renderBanner(error: SearchError) {
    const hass = this.hass;
    return html`<div class="banner" role="alert">
      <ha-icon icon=${ICONS.error}></ha-icon>
      <span class="banner-text" title=${error.message || nothing}>${t(hass, "error.title")}: ${errorDetail(hass, error.failure)}</span>
      <button class="text-btn quiet retry" type="button" @click=${this.retry}>${t(hass, "error.retry")}</button>
    </div>`;
  }

  private renderSkeleton() {
    return html`<div class="skeleton" aria-hidden="true">
      ${skeletonRows(SKELETON_ROWS)}
    </div>`;
  }

  static override styles = searchStyles;
}

if (!customElements.get(TAG)) customElements.define(TAG, MasshaSearch);

declare global {
  interface HTMLElementTagNameMap {
    "massha-search": MasshaSearch;
  }
}
