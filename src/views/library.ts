// Music library browser with category filters, pagination and nested album, playlist, artist and folder levels.

import { html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { skeletonRows } from "../components/skeletons.ts";
import { repeat } from "lit/directives/repeat.js";
import { NEEDS, errorDetail, rawError } from "../api/ma.ts";
import type { MediaItem } from "../api/types.ts";
import { rowHassFor } from "./collection-updates.ts";
import { LIBRARY_TAB_CATEGORIES, type LibraryTab, type HomeAssistant, type TabParams } from "../types.ts";
import { t as tPanel } from "../i18n/panel.ts";
import "../components/chip-row.ts";
import "../components/cover.ts";
import { MENU_EVENT, PLAY_EVENT, fire, type ItemEventDetail, type MenuActionId, type PlayEventDetail } from "../components/events.ts";
import { ICONS, typeIcon } from "../components/icons.ts";
import "../components/media-row.ts";
import { MasshaPanel } from "../components/panel.ts";
import {
  chipStyles,
  fieldStyles,
  iconButtonStyles,
  menuStyles,
  placeholderStyles,
  skeletonStyles,
  textButtonStyles,
  visuallyHidden,
} from "../components/styles.ts";
import { canRun } from "../core/guard.ts";
import { getPlayers } from "../core/players.ts";
import { LatestOnly, debounce, type Debounced } from "../core/sequencer.ts";
import { categoryWord, t as tc, type CategoryLabel } from "../i18n/common.ts";
import { t, tp } from "../i18n/library.ts";
import { NoPlayerError, loadDetail, type ArtistData, type ContainerData, type DetailData, type FolderData } from "./library/detail.ts";
import { LibraryListStore, type CategoryState } from "./library/list-store.ts";
import {
  DEFAULT_CATEGORY,
  FILTER_DEBOUNCE_MS,
  LIBRARY_CATEGORIES,
  browsePlayer,
  isLibraryCategory,
  libraryHassRelevant,
  parseOpen,
  sameQuery,
  sortOrdersFor,
  targetFromItem,
  type LibraryCategory,
  type ListQuery,
  type OpenTarget,
  type SortOrder,
} from "./library/model.ts";
import { libraryStyles } from "./library/styles.ts";

/** The ⋮ in the detail head of an album/playlist/artist. */
const CONTAINER_MENU_ACTIONS: readonly MenuActionId[] = ["next", "add", "replace", "radio"];

/** Plural category names shared with the search (common.ts). */
const CATEGORY_LABELS: Record<LibraryCategory, CategoryLabel> = {
  playlist: "types.playlists",
  album: "types.albums",
  artist: "types.artists",
  track: "types.tracks",
  radio: "types.radio",
  podcast: "types.podcasts",
  audiobook: "types.audiobooks",
};

const TAG = "massha-library";

/** `params.filter` of the library tab: list settings to show (e.g. "all favorite albums"). */
interface LibraryFilter {
  mediaType?: LibraryCategory;
  favorite?: boolean;
}

/** Reads `params.filter`; unknown media types and non-boolean switches are ignored. */
export function parseFilter(params: TabParams | undefined): LibraryFilter | undefined {
  const filter = params?.filter;
  if (!filter || typeof filter !== "object") return undefined;
  const f = filter as Record<string, unknown>;
  const out: LibraryFilter = {};
  if (isLibraryCategory(f.mediaType)) out.mediaType = f.mediaType;
  if (typeof f.favorite === "boolean") out.favorite = f.favorite;
  return out.mediaType !== undefined || out.favorite !== undefined ? out : undefined;
}

export const LIB_ICONS = {
  back: "mdi:arrow-left",
  refresh: "mdi:refresh",
  sort: "mdi:sort",
  favorite: "mdi:heart",
  favoriteOff: "mdi:heart-outline",
  check: "mdi:check",
  filter: ICONS.search,
  clear: ICONS.close,
  error: ICONS.error,
  info: ICONS.info,
} as const;

type DetailStatus = "idle" | "loading" | "ready" | "error";

/** One level of the detail stack. */
export interface DetailEntry {
  readonly id: number;
  readonly target: OpenTarget;
  status: DetailStatus;
  data: DetailData | undefined;
  /** Raw error message (title only). */
  error: string | undefined;
  /** The error itself, for errorDetail(). */
  failure: unknown;
  noPlayer: boolean;
  /** Player that served the last request. */
  entity: string | undefined;
  scrollTop: number;
  /** Element that opened this level (focus returns there on Back to the overview). */
  opener: HTMLElement | undefined;
  readonly seq: LatestOnly;
}

const SKELETON_ROWS = 7;
/** Room kept free below the sort menu (px). */
const MENU_MARGIN_PX = 8;

export class MasshaLibrary extends MasshaPanel {
  static override properties = {
    ...MasshaPanel.properties,
    section: { attribute: false },
    _category: { state: true },
    _stack: { state: true },
    _sortOpen: { state: true },
  };

  /** Set at creation for a dedicated sidebar entry; the main Library keeps its category chips. */
  declare section?: LibraryTab;
  /** Active category of the overview. */
  declare _category: LibraryCategory;
  /** Detail levels; empty = overview. */
  declare _stack: DetailEntry[];
  declare _sortOpen: boolean;

  /** Lists per category (cache). */
  readonly store: LibraryListStore;
  private readonly filterDebounce: Debounced<[LibraryCategory]>;
  /** URI of the last play menu opened from a row of this tab ("Open" there is internal). */
  private menuUri: string | undefined;
  private pendingFocus: "back" | "sort" | "menu" | "overview" | HTMLElement | undefined;
  /** "Load more" had the focus: index of the first new row once it has loaded. */
  private focusAfterMore: number | undefined;
  private restoreScroll = false;
  private shownGeneration = new Map<LibraryCategory, number>();
  private entryIds = 0;
  /** hass of the rows: kept until the language changes (rows read only the language). */
  private rowHass: HomeAssistant | undefined;

  constructor() {
    super();
    this._category = DEFAULT_CATEGORY;
    this._stack = [];
    this._sortOpen = false;
    this.store = new LibraryListStore({
      api: () => this.api,
      changed: () => this.requestUpdate(),
      notifyError: (_message, error) => this.ctx?.notify(t(this.hass, "more.error", { message: errorDetail(this.hass, error) }), "error"),
    });
    this.filterDebounce = debounce((category: LibraryCategory) => this.applyFilter(category), FILTER_DEBOUNCE_MS);
    this.addEventListener("keydown", (ev) => this.onKeyDown(ev));
  }

  override connectedCallback(): void {
    super.connectedCallback();
    // Coming back from another tab: the DOM was detached, scroll positions are reset.
    if (this.hasUpdated) void this.updateComplete.then(() => this.applyScroll());
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.filterDebounce.flush();
    this.menuUri = undefined;
    if (this._sortOpen) this._sortOpen = false;
  }

  /** Visible heading of a dedicated navigation entry, also the name to go back to. */
  protected get heading(): string | undefined {
    return this.section && tPanel(this.hass, `nav.${this.section}`);
  }

  private overviewFocusTarget(): HTMLElement | null {
    return this.renderRoot?.querySelector<HTMLElement>(this.heading ? ".section-heading" : ".chip[aria-pressed=true]") ?? null;
  }

  /** Back in a detail view, else the first overview control. */
  override focus(options?: FocusOptions): void {
    const target = this._stack.length
      ? this.renderRoot?.querySelector<HTMLElement>(".detail .back")
      : this.overviewFocusTarget();
    if (target) target.focus(options);
    else super.focus(options);
  }

  /* ---------------------------------------------------------------- */
  /* State helpers                                                     */
  /* ---------------------------------------------------------------- */

  /** Current list state of the overview. */
  get list(): CategoryState {
    return this.store.get(this._category);
  }

  /** Top detail level, undefined in the overview. */
  get detail(): DetailEntry | undefined {
    return this._stack[this._stack.length - 1];
  }

  protected newEntry(target: OpenTarget): DetailEntry {
    this.entryIds += 1;
    return {
      id: this.entryIds,
      target,
      status: "idle",
      data: undefined,
      error: undefined,
      failure: undefined,
      noPlayer: false,
      entity: undefined,
      scrollTop: 0,
      opener: undefined,
      seq: new LatestOnly(),
    };
  }

  private scroller(): HTMLElement | null {
    return this.renderRoot?.querySelector<HTMLElement>(this._stack.length ? ".detail .scroll" : ".overview .scroll") ?? null;
  }

  private saveScroll(): void {
    const el = this.scroller();
    if (!el) return;
    const top = this.detail;
    if (top) top.scrollTop = el.scrollTop;
    else this.list.scrollTop = el.scrollTop;
  }

  private applyScroll(): void {
    const el = this.scroller();
    if (!el) return;
    const value = this.detail ? this.detail.scrollTop : this.list.scrollTop;
    if (el.scrollTop !== value) el.scrollTop = value;
  }

  /* ---------------------------------------------------------------- */
  /* Navigation                                                        */
  /* ---------------------------------------------------------------- */

  /** Opens a detail level on top of the stack. */
  open(target: OpenTarget, opener?: HTMLElement): void {
    if (this.detail?.target.uri === target.uri) return;
    this.saveScroll();
    this._sortOpen = false;
    const entry = this.newEntry(target);
    entry.opener = opener;
    this._stack = [...this._stack, entry];
    this.restoreScroll = true;
    this.pendingFocus = "back";
  }

  /** One level up; at the end the overview in its old state. */
  back(): void {
    const popped = this.detail;
    if (!popped) return;
    const hadFocus = Boolean(this.shadowRoot?.activeElement);
    this._stack = this._stack.slice(0, -1);
    this.restoreScroll = true;
    if (this._stack.length) this.pendingFocus = "back";
    else if (popped.opener?.isConnected) this.pendingFocus = popped.opener;
    else if (hadFocus) this.pendingFocus = "overview";
  }

  private applyParams(): void {
    const filter = parseFilter(this.params);
    if (filter) this.applyListFilter(filter);
    const target = parseOpen(this.params);
    if (!target) return;
    const internal = this.menuUri !== undefined && this.menuUri === target.uri;
    this.menuUri = undefined;
    if (this.detail?.target.uri === target.uri) return;
    if (internal) {
      this.open(target);
      return;
    }
    // From outside: replace the detail levels; the overview below keeps its state.
    if (!this._stack.length) this.saveScroll();
    this._sortOpen = false;
    this._stack = [this.newEntry(target)];
    this.restoreScroll = true;
  }

  /**
   * `params.filter` from outside: the overview shows that category with the favorites switch
   * as given and without filter text ("all favorite albums"), loaded anew; an open detail view
   * closes. The sort order stays.
   */
  private applyListFilter(filter: LibraryFilter): void {
    this.filterDebounce.cancel();
    this.menuUri = undefined;
    this._sortOpen = false;
    if (this._stack.length) this._stack = [];
    else this.saveScroll();
    const category = this.section ? LIBRARY_TAB_CATEGORIES[this.section] : filter.mediaType ?? this._category;
    this._category = category;
    const patch: Partial<ListQuery> = { search: "" };
    if (filter.favorite !== undefined) patch.favorite = filter.favorite;
    void this.store.update(category, patch);
    this.restoreScroll = true;
  }

  private onOpen(ev: CustomEvent<ItemEventDetail>): void {
    const item = ev.detail?.item;
    const target = item ? targetFromItem(item) : undefined;
    if (!target) return;
    ev.stopPropagation();
    const origin = ev.composedPath()[0];
    this.open(target, origin instanceof HTMLElement ? origin : undefined);
  }

  private onMenu(ev: CustomEvent<ItemEventDetail>): void {
    this.menuUri = ev.detail?.item?.uri;
  }

  private onKeyDown(ev: KeyboardEvent): void {
    if (ev.key !== "Escape" || ev.defaultPrevented) return;
    if (this._sortOpen) {
      ev.preventDefault();
      ev.stopPropagation();
      this.closeSort(true);
      return;
    }
    if (this._stack.length) {
      ev.preventDefault();
      ev.stopPropagation();
      this.back();
    }
  }

  /* ---------------------------------------------------------------- */
  /* Overview actions                                                  */
  /* ---------------------------------------------------------------- */

  selectCategory(category: LibraryCategory): void {
    if (this.section || category === this._category) return;
    this.filterDebounce.flush();
    this.saveScroll();
    this._sortOpen = false;
    this._category = category;
    this.restoreScroll = true;
  }

  private applyFilter(category: LibraryCategory): void {
    const state = this.store.get(category);
    if (state.status === "loading" || state.status === "error" || !sameQuery(state.query, state.loadedQuery)) {
      void this.store.restart(category);
    }
  }

  private onFilterInput(ev: Event): void {
    const value = (ev.target as HTMLInputElement).value;
    void this.store.update(this._category, { search: value }, false);
    this.filterDebounce(this._category);
  }

  private onFilterKeyDown(ev: KeyboardEvent): void {
    if (ev.key === "Enter") {
      ev.preventDefault();
      this.filterDebounce.flush();
    }
  }

  private clearFilter(): void {
    this.filterDebounce.cancel();
    const state = this.list;
    void this.store.update(this._category, { search: "" }, false);
    if (!sameQuery(state.query, state.loadedQuery)) void this.store.restart(this._category);
    this.renderRoot.querySelector<HTMLInputElement>(".filter input")?.focus();
  }

  private toggleFavorite(): void {
    this.filterDebounce.cancel();
    void this.store.update(this._category, { favorite: !this.list.query.favorite });
  }

  private refresh(): void {
    this.filterDebounce.cancel();
    void this.store.restart(this._category);
  }

  private loadMore(ev: Event): void {
    const state = this.list;
    if (state.loadingMore) return;
    const hadFocus = this.shadowRoot?.activeElement === ev.currentTarget;
    const firstNew = state.items.length;
    const category = state.category;
    void this.store.loadMore(category).then(() => {
      if (!hadFocus || this._stack.length || this._category !== category) return;
      if (this.list.items.length > firstNew) {
        this.focusAfterMore = firstNew;
        this.requestUpdate();
      }
    });
  }

  private toggleSort(): void {
    this._sortOpen = !this._sortOpen;
    if (this._sortOpen) this.pendingFocus = "menu";
  }

  private closeSort(focusButton: boolean): void {
    this._sortOpen = false;
    if (focusButton) this.pendingFocus = "sort";
  }

  private chooseSort(order: SortOrder): void {
    this.closeSort(true);
    this.filterDebounce.cancel();
    if (order === this.list.query.orderBy && this.list.status !== "error") return;
    void this.store.update(this._category, { orderBy: order });
  }

  private onSortMenuKeyDown(ev: KeyboardEvent): void {
    const items = [...this.renderRoot.querySelectorAll<HTMLElement>(".menu-item")];
    if (!items.length) return;
    const current = items.indexOf(this.shadowRoot?.activeElement as HTMLElement);
    let next: number | undefined;
    if (ev.key === "ArrowDown") next = (current + 1) % items.length;
    else if (ev.key === "ArrowUp") next = (current - 1 + items.length) % items.length;
    else if (ev.key === "Home") next = 0;
    else if (ev.key === "End") next = items.length - 1;
    else if (ev.key === "Tab") {
      this.closeSort(false);
      return;
    }
    if (next === undefined) return;
    ev.preventDefault();
    items[next]?.focus();
  }

  /* ---------------------------------------------------------------- */
  /* Detail actions                                                    */
  /* ---------------------------------------------------------------- */

  /** Player that serves browse: the selected one if it can, else another speaker. */
  protected browseEntity(): string | undefined {
    return browsePlayer(this.hass, this.playerId, getPlayers(this.hass, this.config?.players));
  }

  protected loadEntry(entry: DetailEntry): void {
    const api = this.api;
    if (!api || !this.hass) return;
    entry.status = "loading";
    entry.error = undefined;
    entry.failure = undefined;
    entry.noPlayer = false;
    const entity = this.browseEntity();
    entry.entity = entity;
    this.requestUpdate();
    void entry.seq.run(() => loadDetail(api, entity, entry.target)).then(
      (result) => {
        if (result.stale) return;
        entry.data = result.value;
        entry.status = "ready";
        this.requestUpdate();
      },
      (err: unknown) => {
        entry.status = "error";
        entry.noPlayer = err instanceof NoPlayerError;
        entry.error = rawError(err);
        entry.failure = err;
        this.requestUpdate();
      },
    );
  }

  /** Tap on a track of an album/playlist: play the container from this track. */
  private onTrackPlay(ev: CustomEvent<PlayEventDetail>, entry: DetailEntry): void {
    const detail = ev.detail;
    if (!detail?.item) return;
    const options = detail.options ?? { enqueue: "play" };
    if ((options.enqueue ?? "play") !== "play" || options.radioMode) return;
    ev.stopPropagation();
    void this.api?.playMedia(this.playerId, entry.target.item, { enqueue: "play", startItem: detail.item.uri });
  }

  private playContainer(ev: Event, entry: DetailEntry, radio = false): void {
    const options = radio ? { enqueue: "replace" as const, radioMode: true } : { enqueue: "play" as const };
    fire<PlayEventDetail>(ev.currentTarget as HTMLElement, PLAY_EVENT, { item: entry.target.item, options });
  }

  private menuContainer(ev: Event, entry: DetailEntry): void {
    // "Play" has its own button next to this one, and the view is open already.
    fire<ItemEventDetail>(ev.currentTarget as HTMLElement, MENU_EVENT, { item: entry.target.item, actions: CONTAINER_MENU_ACTIONS });
  }

  /* ---------------------------------------------------------------- */
  /* Update cycle                                                      */
  /* ---------------------------------------------------------------- */

  /**
   * Player updates (position, volume, other players) do not redraw the tab and its rows; see
   * libraryHassRelevant() for what does. Other property and state changes always do.
   */
  protected override shouldUpdate(changed: PropertyValues<this>): boolean {
    if (!this.hasUpdated || !changed.has("hass") || changed.size > 1) return true;
    return libraryHassRelevant(changed.get("hass"), this.hass, this.playerId, getPlayers(this.hass, this.config?.players));
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    this.rowHass = rowHassFor(this.rowHass, this.hass);
    if (changed.has("section") && this.section) this._category = LIBRARY_TAB_CATEGORIES[this.section];
    if (changed.has("params")) this.applyParams();
    if (changed.has("hass")) {
      // Config entry not resolvable before the registry arrived: retry once it changes.
      const previous = changed.get("hass");
      const list = this.list;
      if (previous && previous.entities !== this.hass?.entities && list.status === "error" && list.errorCode !== "service") {
        void this.store.restart(this._category);
      }
    }
    if (!this.api || !this.hass) return;
    const top = this.detail;
    if (top) this.ensureEntry(top, changed);
    else this.ensureOverview(changed);
  }

  /** Loads the shown level when it needs it. */
  protected ensureEntry(entry: DetailEntry, changed: PropertyValues<this>): void {
    const playerMayDiffer = changed.has("hass") || changed.has("playerId");
    if (entry.status === "idle") this.loadEntry(entry);
    // No player was available for browse: retry as soon as one is.
    else if (entry.status === "error" && entry.noPlayer && playerMayDiffer && this.browseEntity()) this.loadEntry(entry);
    // Music Assistant lists the live sources of the browsing speaker, so a folder follows the selection.
    else if (entry.data?.kind === "folder" && entry.status === "ready" && (this.browseEntity() ?? entry.entity) !== entry.entity) {
      this.loadEntry(entry);
    }
  }

  protected ensureOverview(_changed: PropertyValues<this>): void {
    void this.store.ensure(this._category);
  }

  protected override updated(changed: PropertyValues<this>): void {
    super.updated(changed);
    if (!this._stack.length) {
      const list = this.list;
      if (this.shownGeneration.get(list.category) !== list.generation) {
        this.shownGeneration.set(list.category, list.generation);
        this.restoreScroll = true;
      }
    }
    if (this.restoreScroll) {
      this.restoreScroll = false;
      this.applyScroll();
    }
    if (this._sortOpen && changed.has("_sortOpen")) this.fitSortMenu();
    if (this.focusAfterMore !== undefined) {
      const index = this.focusAfterMore;
      this.focusAfterMore = undefined;
      const row = this.renderRoot.querySelectorAll<HTMLElement>(".overview .list massha-media-row")[index];
      row?.focus();
    }
    const focus = this.pendingFocus;
    if (focus) {
      this.pendingFocus = undefined;
      let target: HTMLElement | null | undefined;
      if (focus === "back") target = this.renderRoot.querySelector<HTMLElement>(".detail .back");
      else if (focus === "sort") target = this.renderRoot.querySelector<HTMLElement>(".sort-btn");
      else if (focus === "overview") target = this.overviewFocusTarget();
      else if (focus === "menu") {
        target =
          this.renderRoot.querySelector<HTMLElement>(".menu-item[aria-checked=true]") ??
          this.renderRoot.querySelector<HTMLElement>(".menu-item");
      } else target = focus.shadowRoot?.querySelector<HTMLElement>("button:not([disabled])") ?? focus;
      target?.focus();
    }
  }

  /** Fits the sort menu into the room down to the end of the view. */
  private fitSortMenu(): void {
    const menu = this.renderRoot.querySelector<HTMLElement>(".sort-wrap .menu");
    if (!menu) return;
    const room = Math.floor(this.getBoundingClientRect().bottom - menu.getBoundingClientRect().top - MENU_MARGIN_PX);
    if (room > 0) menu.style.maxHeight = `${room}px`;
  }

  /* ---------------------------------------------------------------- */
  /* Rendering                                                         */
  /* ---------------------------------------------------------------- */

  protected override render() {
    const top = this.detail;
    return html`<div class="root" @massha-open=${this.onOpen} @massha-menu=${this.onMenu}>
      ${this.renderOverview(Boolean(top))} ${top ? this.renderDetail(top) : nothing}
    </div>`;
  }

  private categoryLabel(category: LibraryCategory): string {
    return tc(this.hass, CATEGORY_LABELS[category]);
  }

  /** Category name inside a sentence ("Filter playlists"). */
  private categoryWord(category: LibraryCategory): string {
    return categoryWord(this.hass, CATEGORY_LABELS[category]);
  }

  protected renderOverview(hidden: boolean): TemplateResult {
    const hass = this.hass;
    const state = this.list;
    const category = this._category;
    const label = this.categoryWord(category);
    const order = state.query.orderBy;
    const orderText = t(hass, `sort.${order}`);
    return html`<div class="view overview" ?hidden=${hidden}>
      <h2 class=${this.section ? "section-heading" : "visually-hidden"} tabindex=${this.section ? "-1" : nothing}>${this.heading ?? tc(hass, "tab.library")}</h2>
      <div class="top">
        ${this.section ? nothing : html`<massha-chip-row class="chips" role="group" aria-label=${t(hass, "categories.label")}>
          ${LIBRARY_CATEGORIES.map(
            (c) => html`<button
              class="chip"
              type="button"
              aria-pressed=${c === category ? "true" : "false"}
              @click=${() => this.selectCategory(c)}
            >
              <span class="chip-pill">${this.categoryLabel(c)}</span>
            </button>`,
          )}
        </massha-chip-row>`}
        <div class="toolbar" role="group" aria-label=${t(hass, "toolbar.label")}>
          <label class="filter field">
            <ha-icon icon=${LIB_ICONS.filter}></ha-icon>
            <input
              type="search"
              enterkeyhint="search"
              autocomplete="off"
              spellcheck="false"
              .value=${state.query.search}
              placeholder=${t(hass, "filter.placeholder", { category: label })}
              aria-label=${t(hass, "filter.label", { category: label })}
              @input=${this.onFilterInput}
              @keydown=${this.onFilterKeyDown}
            />
            ${state.query.search
              ? html`<button class="icon-btn secondary" type="button" aria-label=${t(hass, "filter.clear")} @click=${this.clearFilter}>
                  <ha-icon icon=${LIB_ICONS.clear}></ha-icon>
                </button>`
              : nothing}
          </label>
          <button
            class="icon-btn secondary fav"
            type="button"
            aria-pressed=${state.query.favorite ? "true" : "false"}
            aria-label=${t(hass, "favorites.label")}
            @click=${this.toggleFavorite}
          >
            <ha-icon icon=${state.query.favorite ? LIB_ICONS.favorite : LIB_ICONS.favoriteOff}></ha-icon>
          </button>
          <div class="sort-wrap">
            <button
              class="sort-btn"
              type="button"
              aria-haspopup="menu"
              aria-expanded=${this._sortOpen ? "true" : "false"}
              aria-label=${t(hass, "sort.label", { order: orderText })}
              @click=${this.toggleSort}
            >
              <ha-icon icon=${LIB_ICONS.sort}></ha-icon>
              <span class="sort-text" aria-hidden="true">${orderText}</span>
            </button>
            ${this._sortOpen ? this.renderSortMenu(order) : nothing}
          </div>
          <button
            class="icon-btn secondary refresh"
            type="button"
            aria-label=${t(hass, "refresh.label")}
            @click=${this.refresh}
          >
            <ha-icon icon=${LIB_ICONS.refresh}></ha-icon>
          </button>
        </div>
      </div>
      ${this._sortOpen ? html`<div class="scrim" @click=${() => this.closeSort(false)}></div>` : nothing}
      <div class="scroll" @scroll=${this.onOverviewScroll}>${this.renderListBody(state)}</div>
      <div class="visually-hidden" role="status">${this.statusText(state)}</div>
    </div>`;
  }

  protected onOverviewScroll(ev: Event): void {
    if (this._stack.length) return;
    this.list.scrollTop = (ev.currentTarget as HTMLElement).scrollTop;
  }

  private onDetailScroll(ev: Event): void {
    const top = this.detail;
    if (top) top.scrollTop = (ev.currentTarget as HTMLElement).scrollTop;
  }

  private statusText(state: CategoryState): string {
    if (state.status === "loading") return t(this.hass, "list.loading");
    if (state.status === "ready") return t(this.hass, "list.count", { count: state.items.length });
    return "";
  }

  private renderSortMenu(current: SortOrder): TemplateResult {
    const hass = this.hass;
    return html`<div class="menu menu-surface" role="menu" aria-label=${t(hass, "sort.menu")} @keydown=${this.onSortMenuKeyDown}>
      ${sortOrdersFor(this._category).map(
        (order) => html`<button
          class="menu-item menu-option"
          type="button"
          role="menuitemradio"
          aria-checked=${order === current ? "true" : "false"}
          data-order=${order}
          @click=${() => this.chooseSort(order)}
        >
          <span class="check">${order === current ? html`<ha-icon icon=${LIB_ICONS.check}></ha-icon>` : nothing}</span>
          <span>${t(hass, `sort.${order}`)}</span>
        </button>`,
      )}
    </div>`;
  }

  private renderSkeleton(rows: number, coverSize?: number): TemplateResult {
    const style = coverSize ? `--sk-cover: ${coverSize}px` : "";
    return html`<div class="skeleton" aria-hidden="true" style=${style}>
      ${skeletonRows(rows)}
    </div>`;
  }

  private renderListBody(state: CategoryState): TemplateResult {
    const hass = this.hass;
    const label = this.categoryWord(state.category);
    if (state.status === "error") {
      return html`<div class="placeholder state error" role="alert">
        <ha-icon icon=${LIB_ICONS.error}></ha-icon>
        <div class="title">${t(hass, "error.title")}</div>
        <div class="text" title=${state.error ?? nothing}>${errorDetail(hass, state.failure)}</div>
        <button class="text-btn retry" type="button" @click=${this.refresh}>
          <ha-icon icon=${LIB_ICONS.refresh}></ha-icon><span>${t(hass, "retry.label")}</span>
        </button>
      </div>`;
    }
    if (state.items.length === 0) {
      if (state.status !== "ready") return this.renderSkeleton(SKELETON_ROWS);
      const query = state.loadedQuery ?? state.query;
      const search = query.search.trim();
      const text = search
        ? t(hass, "empty.filter", { category: label, query: search })
        : query.favorite
          ? t(hass, "empty.favorites", { category: label })
          : t(hass, "empty.text", { category: label });
      return html`<div class="placeholder state empty">
        <ha-icon icon=${typeIcon(state.category)}></ha-icon>
        <div class="title">${t(hass, "empty.title")}</div>
        <div class="text">${text}</div>
      </div>`;
    }
    const busy = state.status === "loading";
    return html`<div class="list" role="list" aria-label=${t(hass, "list.label", { category: this.categoryLabel(state.category) })} aria-busy=${busy ? "true" : "false"}>
        ${repeat(state.items, (item) => item.uri, (item) => this.renderRow(item))}
      </div>
      ${state.hasMore && !busy
        ? html`<div class="more-wrap">
            <button class="text-btn more" type="button" aria-disabled=${state.loadingMore ? "true" : "false"} @click=${this.loadMore}>
              ${state.loadingMore ? t(hass, "more.loading") : t(hass, "more.label")}
            </button>
          </div>`
        : nothing}`;
  }

  private renderRow(item: MediaItem): TemplateResult {
    return html`<massha-media-row .item=${item} .hass=${this.rowHass} tap-action="auto"></massha-media-row>`;
  }

  /* ---------- detail ---------- */

  private renderDetail(entry: DetailEntry): TemplateResult {
    const hass = this.hass;
    const target = entry.target;
    const previous = this._stack[this._stack.length - 2];
    const backTo = previous ? previous.target.name || previous.target.item.name : this.heading ?? t(hass, "back.overview");
    const backLabel = previous || this.heading ? t(hass, "back.label", { name: backTo }) : t(hass, "back.overview_label");
    const name = target.name || target.item.name;
    const type = tc(hass, `type.${target.mediaType}`);
    return html`<div class="view detail" role="group" aria-label=${t(hass, "detail.label", { type, name })}>
      <div class="bar">
        <button class="back" type="button" aria-label=${backLabel} @click=${() => this.back()}>
          <ha-icon icon=${LIB_ICONS.back}></ha-icon>
          <span aria-hidden="true" dir=${previous ? "auto" : nothing}>${backTo}</span>
        </button>
        ${target.mediaType === "folder" ? this.renderRefresh(entry) : nothing}
      </div>
      <div class="scroll" @scroll=${this.onDetailScroll}>
        ${target.mediaType === "folder" ? html`<h2 class="title folder-title"><bdi>${name}</bdi></h2>` : this.renderHero(entry, name, type)}
        ${this.renderDetailBody(entry, name)}
      </div>
    </div>`;
  }

  /** Folders can change in Music Assistant at any time (files, stations, line-ins). */
  protected renderRefresh(entry: DetailEntry): TemplateResult {
    return html`<button class="icon-btn secondary refresh" type="button" aria-label=${t(this.hass, "refresh.label")} @click=${() => this.loadEntry(entry)}>
      <ha-icon icon=${LIB_ICONS.refresh}></ha-icon>
    </button>`;
  }

  private renderHero(entry: DetailEntry, name: string, type: string): TemplateResult {
    const hass = this.hass;
    const target = entry.target;
    const isArtist = target.mediaType === "artist";
    const data = entry.data?.kind === "folder" ? undefined : entry.data;
    const image = target.item.image ?? data?.image;
    const container = data?.kind === "container" ? data : undefined;
    // Display only: the API checks again when the button is used.
    const playable = canRun(hass, this.playerId, NEEDS.playMedia).ok;
    const count = container
      ? tp(hass, "detail.tracks", container.total)
      : "";
    return html`<div class="hero">
      <massha-cover .src=${image} .icon=${typeIcon(target.mediaType)} ?round=${isArtist}></massha-cover>
      <div class="meta">
        <div class="kind">${type}</div>
        <h2 class="title" dir="auto">${name}</h2>
        ${!isArtist && target.item.subtitle ? html`<div class="sub" dir="auto">${target.item.subtitle}</div>` : nothing}
        ${!isArtist ? html`<div class="count">${count || "\u00a0"}</div>` : nothing}
        <div class="actions">
          <button
            class="pill primary play"
            type="button"
            ?disabled=${!playable}
            aria-label=${t(hass, "detail.play_label", { name })}
            @click=${(ev: Event) => this.playContainer(ev, entry)}
          >
            <ha-icon icon=${ICONS.play}></ha-icon><span aria-hidden="true">${t(hass, "detail.play")}</span>
          </button>
          ${isArtist
            ? html`<button
                class="pill radio"
                type="button"
                ?disabled=${!playable}
                aria-label=${t(hass, "detail.radio_label", { name })}
                title=${t(hass, "detail.radio")}
                @click=${(ev: Event) => this.playContainer(ev, entry, true)}
              >
                <ha-icon icon=${ICONS.radio}></ha-icon><span class="label" aria-hidden="true">${t(hass, "detail.radio")}</span>
              </button>`
            : html`<button
                class="icon-btn secondary more-btn"
                type="button"
                aria-haspopup="menu"
                aria-expanded="false"
                aria-label=${t(hass, "detail.more", { name })}
                @click=${(ev: Event) => this.menuContainer(ev, entry)}
              >
                <ha-icon icon=${ICONS.more}></ha-icon>
              </button>`}
        </div>
      </div>
    </div>`;
  }

  protected renderDetailBody(entry: DetailEntry, name: string): TemplateResult {
    const hass = this.hass;
    if (entry.status === "error") {
      return html`<div class="placeholder state error" role="alert">
        <ha-icon icon=${LIB_ICONS.info}></ha-icon>
        <div class="title">${t(hass, "detail.error_title", { name })}</div>
        <div class="text" title=${entry.noPlayer ? nothing : (entry.error ?? nothing)}>
          ${entry.noPlayer ? t(hass, "detail.no_player") : errorDetail(hass, entry.failure)}
        </div>
        <button class="text-btn retry" type="button" @click=${() => this.loadEntry(entry)}>
          <ha-icon icon=${LIB_ICONS.refresh}></ha-icon><span>${t(hass, "retry.label")}</span>
        </button>
      </div>`;
    }
    const data = entry.data;
    // A folder keeps its entries while it loads again.
    if (data?.kind === "folder") return this.renderFolder(data, name, entry.status === "loading");
    if (entry.status !== "ready" || !data) return this.renderSkeleton(6, 40);
    return data.kind === "container" ? this.renderContainer(entry, data) : this.renderArtist(data, name);
  }

  private renderContainer(entry: DetailEntry, data: ContainerData): TemplateResult {
    const hass = this.hass;
    if (data.tracks.length === 0) return html`<div class="quiet">${t(hass, "detail.no_tracks")}</div>`;
    return html`<div
      class="list compact tracks"
      role="list"
      aria-label=${t(hass, "detail.tracks_title")}
      @massha-play=${(ev: CustomEvent<PlayEventDetail>) => this.onTrackPlay(ev, entry)}
    >
      ${repeat(data.tracks, (item) => item.uri, (item) => this.renderRow(item))}
    </div>`;
  }

  private renderFolder(data: FolderData, name: string, busy: boolean): TemplateResult {
    const hass = this.hass;
    if (data.items.length === 0) {
      return html`<div class="placeholder state empty">
        <ha-icon icon=${typeIcon("folder")}></ha-icon>
        <div class="title">${t(hass, "empty.title")}</div>
      </div>`;
    }
    return html`<div class="list" role="list" aria-label=${name} aria-busy=${busy ? "true" : "false"}>
        ${repeat(data.items, (item) => item.uri, (item) => this.renderRow(item))}
      </div>
      ${data.cut
        ? html`<div class="note"><ha-icon icon=${LIB_ICONS.info}></ha-icon><span>${t(hass, "folders.cut", { count: data.items.length })}</span></div>`
        : nothing}`;
  }

  private renderArtist(data: ArtistData, name: string): TemplateResult {
    const hass = this.hass;
    const note = data.searchOnly
      ? html`<div class="note"><ha-icon icon=${LIB_ICONS.info}></ha-icon><span>${t(hass, "detail.search_only")}</span></div>`
      : nothing;
    if (data.tracks.length === 0 && data.albums.length === 0) {
      return html`${note}<div class="quiet">${t(hass, "detail.no_items", { name })}</div>`;
    }
    return html`${note}
      ${data.tracks.length
        ? html`<h3 class="section-title">${t(hass, "detail.top_tracks")}</h3>
            <div class="list compact top-tracks" role="list" aria-label=${t(hass, "detail.top_tracks")}>
              ${repeat(data.tracks, (item) => item.uri, (item) => this.renderRow(item))}
            </div>`
        : nothing}
      ${data.albums.length
        ? html`<h3 class="section-title">${t(hass, "detail.albums")}</h3>
            <div class="list albums" role="list" aria-label=${t(hass, "detail.albums")}>
              ${repeat(data.albums, (item) => item.uri, (item) => this.renderRow(item))}
            </div>`
        : nothing}`;
  }

  static override styles = [
    iconButtonStyles,
    chipStyles,
    fieldStyles,
    menuStyles,
    textButtonStyles,
    placeholderStyles,
    skeletonStyles,
    visuallyHidden,
    libraryStyles,
  ];
}

if (!customElements.get(TAG)) customElements.define(TAG, MasshaLibrary);

declare global {
  interface HTMLElementTagNameMap {
    "massha-library": MasshaLibrary;
  }
}
