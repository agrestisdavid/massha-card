// Queue column with capability-aware paging, track selection and local refresh handling.

import { html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { repeat } from "lit/directives/repeat.js";
import { NEEDS, errorDetail, errorReason, errorText, rawError, type QueueAction, type QueueChangedDetail } from "../api/ma.ts";
import { SUBTITLE_SEPARATOR } from "../api/normalize.ts";
import { QUEUE_SHARE_MS } from "../api/queue-cache.ts";
import type { QueueInfo, QueueItem } from "../api/types.ts";
import "../components/cover.ts";
import { coverSource, hasMaQueue, isIdleWithMedia, mediaKey, nowPlaying, queueKey } from "../components/player-info.ts";
import { ICONS, typeIcon } from "../components/icons.ts";
import { mediaLine } from "../components/media-line.ts";
import { MasshaPanel } from "../components/panel.ts";
import { iconButtonStyles, placeholderStyles, skeletonStyles, textButtonStyles, visuallyHidden } from "../components/styles.ts";
import { queueItems as announcesQueueItems } from "../core/capabilities.ts";
import { supports } from "../core/features.ts";
import { isUnavailableState } from "../core/guard.ts";
import { playerName } from "../core/players.ts";
import { formatTime } from "../core/progress.ts";
import { LatestOnly } from "../core/sequencer.ts";
import { formatNumber, languageOf } from "../i18n/index.ts";
import { t, tp } from "../i18n/queue.ts";
import type { HassEntity, HomeAssistant } from "../types.ts";
import {
  PAGE_SIZE,
  QUEUE_CHANGE_SETTLE_MS,
  LOAD_MORE_THRESHOLD_PX,
  ROW_HEIGHT_PX,
  addPage,
  earlierCount,
  firstPageOffset,
  listFromInfo,
  nextPage,
  pageCovers,
  playerViewKey,
  previousPage,
  queueRefreshKey,
  renderedIndices,
  shownRange,
  visibleRange,
  type QueueList,
} from "./queue/model.ts";
import { queueStyles } from "./queue/styles.ts";

const TAG = "massha-queue";

/** Queue state: none (no request: no player, no MA queue), loading, ready, error. */
type QueueStatus = "none" | "loading" | "ready" | "error";

/** localStorage key: the note about a newer Home Assistant was hidden once (shown at most once). */
export const HINT_STORAGE_KEY = "massha-card:queue-hint-hidden";
/** Time to reset the two-step "clear queue" confirmation (as in "Now playing"). */
const CLEAR_CONFIRM_MS = 3000;
/** Rows a Page up/down moves the focus. */
const PAGE_KEY_ROWS = 8;
/** Queue actions that always change the current medium. */
const MEDIUM_ACTIONS: ReadonlySet<QueueAction> = new Set<QueueAction>(["next", "previous", "jump"]);

function storageGet(key: string): string | null {
  try {
    return globalThis.localStorage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function storageSet(key: string, value: string): void {
  try {
    globalThis.localStorage?.setItem(key, value);
  } catch {
    // Private mode or blocked storage: the note stays hidden for this page only.
  }
}

/** True when the player can have a Music Assistant queue to show (not for AirPlay and the like). */
function queueable(stateObj: HassEntity | undefined): boolean {
  return Boolean(stateObj) && !isUnavailableState(stateObj!.state) && stateObj!.state !== "off" && hasMaQueue(stateObj);
}

export class MasshaQueue extends MasshaPanel {
  static override properties = {
    ...MasshaPanel.properties,
    showNowPlaying: { attribute: false },
    _status: { state: true },
    _info: { state: true },
    _list: { state: true },
    _error: { state: true },
    _expanded: { state: true },
    _window: { state: true },
    _loadingMore: { state: true },
    _loadingEarlier: { state: true },
    _confirmClear: { state: true },
    _hintHidden: { state: true },
    _rovingId: { state: true },
    _jumping: { state: true },
  };

  /** The shell already shows the current medium in its player bar. */
  declare showNowPlaying: boolean;
  declare _status: QueueStatus;
  /** Last answer (details: current, next, count; `page` in full mode). */
  declare _info: QueueInfo | undefined;
  /** Loaded part of the list (full mode only). */
  declare _list: QueueList | undefined;
  declare _error: unknown;
  /** "Played before" unfolded. */
  declare _expanded: boolean;
  /** Rows in view, relative to the shown rows: [from, to). */
  declare _window: [number, number];
  declare _loadingMore: boolean;
  declare _loadingEarlier: boolean;
  declare _confirmClear: boolean;
  declare _hintHidden: boolean;
  /** queue_item_id of the row with tabindex 0 (jump mode). */
  declare _rovingId: string | undefined;
  /** queue_item_id of a running jump. */
  declare _jumping: string | undefined;

  private readonly seq = new LatestOnly();
  /** Bumped with every new list: answers of "load more" for an older list are dropped. */
  private generation = 0;
  /** Player the queue state belongs to. */
  private queuePlayer: string | undefined;
  /** queueRefreshKey() of the last request. */
  private requestedKey: string | undefined;
  /** The last request asked for the list (full mode). */
  private requestedFull = false;
  /** mediaKey() of the last request (shared api.queue key). */
  private requestedMedia: string | undefined;
  /** Fetch again on the next update even with the same key. */
  private stale = false;
  private wasConnected = false;
  private fetchStartedAt = 0;
  private changeAt = 0;
  /** Every queue-changed event since the timer started came from next/previous/jump. */
  private changeMediaOnly = false;
  private changeTimer: ReturnType<typeof setTimeout> | undefined;
  private confirmTimer: ReturnType<typeof setTimeout> | undefined;
  private unsubscribe: (() => void) | undefined;
  private subscribedApi: unknown;
  private frame: number | undefined;
  private resizeObserver: ResizeObserver | undefined;
  private observedScroller: HTMLElement | undefined;
  /** After a jump or a key press: bring the focused row into view once drawn. */
  private revealFocus = false;
  /** After a jump: reveal the focused row once the new list is there. */
  private revealOnApply = false;

  constructor() {
    super();
    this.showNowPlaying = true;
    this._status = "none";
    this._info = undefined;
    this._list = undefined;
    this._error = undefined;
    this._expanded = false;
    this._window = visibleRange(0, 0, 0, Number.MAX_SAFE_INTEGER);
    this._loadingMore = false;
    this._loadingEarlier = false;
    this._confirmClear = false;
    this._hintHidden = storageGet(HINT_STORAGE_KEY) === "1";
    this._rovingId = undefined;
    this._jumping = undefined;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.subscribe();
    if (this.wasConnected) {
      // Shown again: the queue may have changed meanwhile.
      this.stale = true;
      this.requestUpdate();
    }
    this.wasConnected = true;
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.unsubscribeEvents();
    if (this.changeTimer !== undefined) clearTimeout(this.changeTimer);
    this.changeTimer = undefined;
    if (this.frame !== undefined) cancelAnimationFrame(this.frame);
    this.frame = undefined;
    this.resizeObserver?.disconnect();
    this.resizeObserver = undefined;
    this.observedScroller = undefined;
    this.resetConfirm();
  }

  /** Current mode of the shown queue (for tests and the preview). */
  get mode(): "basic" | "full" | "jump" | undefined {
    if (this._status !== "ready" || !this._info) return undefined;
    if (!this._list) return "basic";
    return this.api?.queueCapabilities(this.playerId).jump ? "jump" : "full";
  }

  private stateObj(): HassEntity | undefined {
    return this.playerId ? this.hass?.states[this.playerId] : undefined;
  }

  /* ---------------------------------------------------------------- */
  /* Updates and queue-changed events                                  */
  /* ---------------------------------------------------------------- */

  private subscribe(): void {
    if (!this.isConnected || !this.api || this.subscribedApi === this.api) return;
    this.unsubscribeEvents();
    this.unsubscribe = this.api.onQueueChanged(this.onQueueChanged);
    this.subscribedApi = this.api;
  }

  private unsubscribeEvents(): void {
    this.unsubscribe?.();
    this.unsubscribe = undefined;
    this.subscribedApi = undefined;
  }

  private readonly onQueueChanged = (detail: QueueChangedDetail): void => {
    if (detail.entityId !== this.playerId) return;
    // Next, previous and jumps change the medium: its refresh covers the event, also when HA
    // sent the new state before the service call returned (then that fetch started just before).
    const mediaOnly = MEDIUM_ACTIONS.has(detail.action) && (this.changeTimer === undefined || this.changeMediaOnly);
    this.changeMediaOnly = mediaOnly;
    this.changeAt = Date.now();
    if (this.changeTimer !== undefined) clearTimeout(this.changeTimer);
    this.changeTimer = setTimeout(() => {
      this.changeTimer = undefined;
      const coveredFrom = this.changeMediaOnly ? this.changeAt - QUEUE_CHANGE_SETTLE_MS : this.changeAt;
      if (this.fetchStartedAt >= coveredFrom) return;
      this.stale = true;
      this.requestUpdate();
    }, QUEUE_CHANGE_SETTLE_MS);
  };

  /** No work for hass updates that change nothing this column shows (position, volume, …). */
  protected override shouldUpdate(changed: PropertyValues<this>): boolean {
    if (changed.size === 1 && changed.has("hass") && !this.stale) {
      const old = changed.get("hass") as HomeAssistant | undefined;
      const hass = this.hass;
      const id = this.playerId;
      if (
        old &&
        hass &&
        id &&
        playerViewKey(old.states[id]) === playerViewKey(hass.states[id]) &&
        (old as { services?: unknown }).services === (hass as { services?: unknown }).services &&
        languageOf(old) === languageOf(hass) &&
        old.entities === hass.entities &&
        old.devices === hass.devices
      ) {
        return false;
      }
    }
    return true;
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("api")) this.subscribe();
    if (changed.has("playerId")) this.resetConfirm();
    if (changed.has("hass") || changed.has("playerId") || changed.has("api") || this.stale) this.syncQueue();
  }

  private resetState(): void {
    this.seq.cancel();
    this.generation += 1;
    this.requestedKey = undefined;
    this._info = undefined;
    this._list = undefined;
    this._error = undefined;
    this._status = "none";
    this._loadingMore = false;
    this._loadingEarlier = false;
    this._jumping = undefined;
  }

  private syncQueue(): void {
    const id = this.playerId;
    const api = this.api;
    const stateObj = this.stateObj();
    if (id !== this.queuePlayer) {
      this.queuePlayer = id;
      this.resetState();
      this.requestedMedia = undefined;
      this._expanded = false;
      this._rovingId = undefined;
      this.resetScroll();
    }
    const full = api ? api.queueCapabilities(id).items : false;
    const wanted = id && api && queueable(stateObj) ? queueRefreshKey(id, stateObj) : undefined;
    if (wanted === undefined) {
      this.stale = false;
      if (this._status !== "none" || this.requestedKey !== undefined) this.resetState();
      return;
    }
    if (wanted === this.requestedKey && full === this.requestedFull && !this.stale) return;
    const media = mediaKey(id, stateObj);
    // Shown again, changed, or the same medium with another shuffle/repeat: a new answer. A new
    // medium (or the first show) shares a single request with the playback controls (api.queue).
    const maxAge = this.stale || media === this.requestedMedia ? 0 : QUEUE_SHARE_MS;
    this.requestedKey = wanted;
    this.requestedFull = full;
    this.requestedMedia = media;
    this.stale = false;
    if (!this._info) this._status = "loading";
    void this.fetchQueue(id!, media, maxAge, full);
  }

  private async fetchQueue(playerId: string, media: string, maxAge: number, full: boolean): Promise<void> {
    const api = this.api!;
    this.fetchStartedAt = Date.now();
    const previousCurrent = this._list?.currentIndex;
    try {
      const result = await this.seq.run(async () => {
        if (!full) return api.queue(playerId, media, maxAge);
        let info = await api.queue(playerId, media, maxAge, { limit: PAGE_SIZE, offset: firstPageOffset(previousCurrent) });
        // The first page must hold the current item; a shared basic answer has no page at all.
        if (info && info.itemCount > 0 && api.queueCapabilities(playerId).items) {
          const current = Math.min(info.currentIndex ?? 0, info.itemCount - 1);
          if (!pageCovers(info.page, current)) info = (await api.getQueuePage(playerId, { limit: PAGE_SIZE, offset: current })) ?? info;
        }
        return info;
      });
      if (result.stale) return;
      // A server that refused the list answered in the basic form: no second request for it.
      this.requestedFull = api.queueCapabilities(playerId).items;
      this.apply(result.value);
    } catch (err) {
      this.generation += 1;
      this._error = err;
      this._status = "error";
      this._info = undefined;
      this._list = undefined;
      this._loadingMore = false;
      this._loadingEarlier = false;
    }
  }

  /** Shows a fresh answer: the list in full mode (with a page), else the basic view. */
  private apply(info: QueueInfo | undefined): void {
    this.generation += 1;
    this._loadingMore = false;
    this._loadingEarlier = false;
    this._error = undefined;
    this._info = info;
    this._status = "ready";
    const list = info?.page && this.api?.queueCapabilities(this.playerId).items ? listFromInfo(info) : undefined;
    this._list = list;
    this.revealFocus = this.revealOnApply;
    this.revealOnApply = false;
    if (list && this._expanded && list.start > 0 && list.start >= earlierCount(list)) void this.loadEarlier();
  }

  /* ---------------------------------------------------------------- */
  /* Paging                                                            */
  /* ---------------------------------------------------------------- */

  private async loadPage(direction: "more" | "earlier"): Promise<void> {
    const list = this._list;
    const id = this.playerId;
    const api = this.api;
    const busy = direction === "more" ? this._loadingMore : this._loadingEarlier;
    if (!list || !id || !api || busy) return;
    const page = direction === "more" ? nextPage(list) : previousPage(list);
    if (!page) return;
    const generation = this.generation;
    if (direction === "more") this._loadingMore = true;
    else this._loadingEarlier = true;
    try {
      const info = await api.getQueuePage(id, page);
      if (generation !== this.generation) return;
      if (info?.page && this._list) this._list = addPage(this._list, info.page, info);
      else {
        // The server refused the page: basic view from now on.
        this.requestedFull = api.queueCapabilities(id).items;
        this.apply(info);
      }
    } catch (err) {
      if (generation === this.generation) this.ctx?.notify(errorText(this.hass, err), "error");
    } finally {
      if (generation === this.generation) {
        if (direction === "more") this._loadingMore = false;
        else this._loadingEarlier = false;
      }
    }
  }

  /** Loads the next page ("Load more", scrolling to the end, arrow down past the end). */
  loadMore(): Promise<void> {
    return this.loadPage("more");
  }

  /** Loads the page before the loaded block ("Played before"). */
  loadEarlier(): Promise<void> {
    return this.loadPage("earlier");
  }

  private toggleEarlier(): void {
    this._expanded = !this._expanded;
    const list = this._list;
    if (this._expanded && list && list.start > 0) void this.loadEarlier();
  }

  /* ---------------------------------------------------------------- */
  /* Windowing                                                         */
  /* ---------------------------------------------------------------- */

  private scroller(): HTMLElement | null {
    return this.renderRoot.querySelector<HTMLElement>(".scroll");
  }

  private resetScroll(): void {
    const scroller = this.renderRoot?.querySelector?.<HTMLElement>(".scroll");
    if (scroller) scroller.scrollTop = 0;
    this._window = visibleRange(0, 0, 0, Number.MAX_SAFE_INTEGER);
  }

  private readonly onScroll = {
    handleEvent: (): void => this.scheduleWindow(),
    passive: true,
  };

  private scheduleWindow(): void {
    if (this.frame !== undefined) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = undefined;
      this.syncWindow();
      this.maybeLoadMore();
    });
  }

  /** Recomputes the rows in view from the scroll position. */
  syncWindow(): void {
    const scroller = this.scroller();
    const listEl = this.renderRoot.querySelector<HTMLElement>(".list");
    const list = this._list;
    if (!scroller || !listEl || !list) return;
    const [from, to] = shownRange(list, this._expanded);
    const next = visibleRange(scroller.scrollTop, scroller.clientHeight, listEl.offsetTop, to - from);
    if (next[0] !== this._window[0] || next[1] !== this._window[1]) this._window = next;
  }

  private maybeLoadMore(): void {
    const scroller = this.scroller();
    if (!scroller || !this._list || !nextPage(this._list)) return;
    const height = scroller.clientHeight;
    if (height > 0 && scroller.scrollTop + height >= scroller.scrollHeight - LOAD_MORE_THRESHOLD_PX) void this.loadMore();
  }

  /* ---------------------------------------------------------------- */
  /* Actions                                                           */
  /* ---------------------------------------------------------------- */

  private async jump(item: QueueItem, index: number): Promise<void> {
    const list = this._list;
    if (!list || this._jumping || index === list.currentIndex) return;
    this._rovingId = item.queueItemId;
    this._jumping = item.queueItemId;
    try {
      const ok = await this.api?.playQueueItem(this.playerId, item.queueItemId);
      if (ok) this.revealOnApply = true;
    } finally {
      this._jumping = undefined;
    }
  }

  private onClear(): void {
    if (!this._confirmClear) {
      this._confirmClear = true;
      this.confirmTimer = setTimeout(() => {
        this.confirmTimer = undefined;
        this._confirmClear = false;
      }, CLEAR_CONFIRM_MS);
      return;
    }
    this.resetConfirm();
    void this.clearQueue();
  }

  private async clearQueue(): Promise<void> {
    const ok = await this.api?.clearPlaylist(this.playerId);
    if (ok) this.ctx?.notify(t(this.hass, "clear.done"));
    // The api reports queue-changed: the column asks again.
  }

  private resetConfirm(): void {
    if (this.confirmTimer !== undefined) clearTimeout(this.confirmTimer);
    this.confirmTimer = undefined;
    this._confirmClear = false;
  }

  private hideHint(): void {
    storageSet(HINT_STORAGE_KEY, "1");
    this._hintHidden = true;
    // The button goes away: the focus stays in the column, on its title.
    void this.updateComplete.then(() => this.renderRoot.querySelector<HTMLElement>(".head h2")?.focus());
  }

  private retry(): void {
    this.stale = true;
    this.requestUpdate();
  }

  /** Arrow keys, Home/End and Page up/down move the focus stop between rows (jump mode). */
  private async onListKeyDown(ev: KeyboardEvent): Promise<void> {
    const list = this._list;
    const row = (ev.target as HTMLElement | null)?.closest?.<HTMLElement>("[data-index]");
    if (!list || !row) return;
    const index = Number(row.dataset.index);
    const [from, to] = shownRange(list, this._expanded);
    let target: number;
    switch (ev.key) {
      case "ArrowDown":
        target = index + 1;
        break;
      case "ArrowUp":
        target = index - 1;
        break;
      case "PageDown":
        target = index + PAGE_KEY_ROWS;
        break;
      case "PageUp":
        target = index - PAGE_KEY_ROWS;
        break;
      case "Home":
        target = from;
        break;
      case "End":
        target = to - 1;
        break;
      default:
        return;
    }
    ev.preventDefault();
    if (target >= to && nextPage(list)) void this.loadMore();
    target = Math.max(from, Math.min(to - 1, target));
    if (target === index) return;
    await this.focusRow(target);
  }

  /** Makes the row at absolute `index` the focus stop, draws it and focuses it. */
  async focusRow(index: number): Promise<void> {
    const list = this._list;
    const item = list?.items[index - list.start];
    if (!item) return;
    this._rovingId = item.queueItemId;
    await this.updateComplete;
    this.renderRoot.querySelector<HTMLElement>(`[data-index="${index}"] .row-body`)?.focus();
    this.revealFocus = true;
    this.revealRow();
  }

  /** Scrolls the focused row into view (after a jump or a key press). */
  private revealRow(): void {
    if (!this.revealFocus) return;
    this.revealFocus = false;
    const active = this.renderRoot instanceof ShadowRoot ? this.renderRoot.activeElement : null;
    const row = active?.closest<HTMLElement>(".row");
    const scroller = this.scroller();
    if (!row || !scroller) return;
    const top = row.offsetTop + (this.renderRoot.querySelector<HTMLElement>(".list")?.offsetTop ?? 0);
    if (top < scroller.scrollTop) scroller.scrollTop = top;
    else if (top + ROW_HEIGHT_PX > scroller.scrollTop + scroller.clientHeight && scroller.clientHeight > 0) {
      scroller.scrollTop = top + ROW_HEIGHT_PX - scroller.clientHeight;
    }
    this.scheduleWindow();
  }

  /* ---------------------------------------------------------------- */
  /* Rendering                                                         */
  /* ---------------------------------------------------------------- */

  private renderPlaceholder(icon: string, title: string, text = "", action: TemplateResult | typeof nothing = nothing, kind = "") {
    return html`<div class="placeholder ${kind}" role=${kind === "error" ? "alert" : nothing}>
      <ha-icon icon=${icon}></ha-icon>
      <div class="title">${title}</div>
      ${text ? html`<div class="text">${text}</div>` : nothing} ${action}
    </div>`;
  }

  private renderHead(stateObj: HassEntity | undefined) {
    const hass = this.hass;
    const info = this._info;
    const list = this._list;
    const count = list ? list.total : undefined;
    return html`<div class="head">
      <h2 tabindex="-1">${t(hass, "title")}</h2>
      ${count !== undefined && count > 0
        ? html`<span class="count" aria-hidden="true">${tp(hass, "short", count)}</span>`
        : nothing}
      ${stateObj && info && this._status === "ready" && supports(stateObj, NEEDS.clearPlaylist) ? this.renderClear(info) : nothing}
    </div>`;
  }

  private renderClear(info: QueueInfo) {
    const hass = this.hass;
    const empty = info.itemCount <= 0;
    const confirm = this._confirmClear && !empty;
    const label = t(hass, confirm ? "clear.confirm_label" : "clear");
    // One button in every state: the focus stays when the queue empties.
    return html`<button
      class="clear ${confirm ? "confirm" : "icon-btn secondary"}"
      type="button"
      aria-label=${label}
      aria-disabled=${empty ? "true" : "false"}
      @click=${empty ? undefined : this.onClear}
    >
      ${confirm ? html`<span>${t(hass, "clear.confirm")}</span>` : html`<ha-icon icon="mdi:playlist-remove"></ha-icon>`}
    </button>`;
  }

  private renderNow(stateObj: HassEntity) {
    const hass = this.hass;
    const media = nowPlaying(stateObj);
    if (!media) return nothing;
    const artist = media.artist ?? media.subtitle;
    const ready = isIdleWithMedia(stateObj) ? t(hass, "ready") : "";
    const sub = [ready, artist].filter(Boolean).join(SUBTITLE_SEPARATOR);
    const cover = coverSource(stateObj, this.api?.peekQueue(this.playerId, queueKey(this.playerId, stateObj)));
    return html`<div class="now">
      <h3 class="label">${t(hass, "now_playing")}</h3>
      <div class="now-row">
        <massha-cover .src=${cover} .size=${120} .icon=${"mdi:music"}></massha-cover>
        <div class="titles">
          <span class="name" dir="auto" title=${media.title}>${media.title}</span>
          ${sub ? html`<span class="sub" dir=${artist ? "auto" : nothing} title=${sub}>${mediaLine(hass, artist, ready)}</span>` : nothing}
        </div>
      </div>
    </div>`;
  }

  private renderSkeleton() {
    return html`<div class="skeleton" role="status" aria-label=${t(this.hass, "loading")}>
      ${[0, 1, 2, 3].map(
        () => html`<div class="sk-row">
          <div class="sk-cover"></div>
          <div class="sk-lines"><div class="sk-line short"></div><div class="sk-line"></div></div>
        </div>`,
      )}
    </div>`;
  }

  private countText(count: number): string {
    return tp(this.hass, "count", count);
  }

  private renderBasic(info: QueueInfo) {
    const hass = this.hass;
    const next = info.next;
    const name = next?.media?.name || next?.name;
    const sub = next?.media?.subtitle;
    const refused = announcesQueueItems(hass) && (this.api?.capabilities.hasFailed("queueItems", this.playerId) ?? false);
    return html`<div class="scroll">
      <h3 class="label">${t(hass, "next_up")}</h3>
        <div class="next-row">
          ${name
            ? html`<massha-cover .src=${next?.media?.image} .size=${120} .icon=${typeIcon(next?.media?.mediaType)}></massha-cover>
                <div class="titles">
                  <span class="name" dir="auto" title=${name}>${name}</span>
                  ${sub ? html`<span class="sub" dir="auto" title=${sub}>${sub}</span>` : nothing}
                </div>`
            : html`<span class="sub">${t(hass, "next_up.none")}</span>`}
        </div>
      ${info.itemCount > 0 ? html`<p class="queue-count">${this.countText(info.itemCount)}</p>` : nothing}
      ${this._hintHidden
        ? nothing
        : html`<p class="note">
            <ha-icon icon=${ICONS.info}></ha-icon>
            <span>${t(hass, refused ? "hint.server" : "hint.basic")}</span>
            <button class="icon-btn secondary dismiss" type="button" aria-label=${t(hass, "hint.dismiss")} @click=${this.hideHint}>
              <ha-icon icon=${ICONS.close}></ha-icon>
            </button>
          </p>`}
    </div>`;
  }

  private rowLabel(item: QueueItem, position: number, current: boolean): string {
    const name = item.media?.name || item.name;
    const artist = item.media?.subtitle;
    const full = artist ? `${name}${SUBTITLE_SEPARATOR}${artist}` : name;
    return t(this.hass, current ? "row.jump_current" : "row.jump", { position, name: full });
  }

  private renderRowContent(item: QueueItem, index: number, current: boolean, jump: boolean) {
    const hass = this.hass;
    const name = item.media?.name || item.name;
    const sub = item.media?.subtitle ?? "";
    const duration = item.duration !== undefined ? formatTime(item.duration) : "";
    return html`<span class="pos" aria-hidden="true">
        ${current ? html`<ha-icon icon="mdi:volume-high"></ha-icon>` : formatNumber(hass, index + 1)}
      </span>
      ${jump
        ? nothing
        : html`<span class="visually-hidden">${t(hass, current ? "row.current" : "row.position", { position: index + 1 })}</span>`}
      <massha-cover .src=${item.media?.image} .size=${120} .icon=${typeIcon(item.media?.mediaType)}></massha-cover>
      <span class="titles">
        <span class="name" dir="auto">${name}</span>
        ${sub ? html`<span class="sub" dir="auto">${sub}</span>` : nothing}
      </span>
      ${duration ? html`<span class="dur" aria-hidden=${jump ? "true" : nothing}>${duration}</span>` : nothing}`;
  }

  private renderList(list: QueueList, jump: boolean) {
    const hass = this.hass;
    const [from, to] = shownRange(list, this._expanded);
    const count = to - from;
    const window: [number, number] = [Math.min(this._window[0], count), Math.min(this._window[1], count)];
    const ids = list.items.map((item) => item.queueItemId);
    const rovingAbs = this.rovingIndex(list, from, to);
    const indices = renderedIndices(window, jump && rovingAbs !== undefined ? rovingAbs - from : undefined).map((i) => i + from);
    const current = list.currentIndex;
    const label = tp(hass, "list.label", list.total);
    return html`<div
      class="list"
      role="list"
      aria-label=${label}
      style="height: ${count * ROW_HEIGHT_PX}px"
      @keydown=${jump ? this.onListKeyDown : undefined}
    >
      ${repeat(
        indices,
        (i) => ids[i - list.start],
        (i) => {
          const item = list.items[i - list.start]!;
          const isCurrent = i === current;
          const cls = `row ${isCurrent ? "current" : ""} ${current !== undefined && i < current ? "played" : ""}`;
          const style = `top: ${(i - from) * ROW_HEIGHT_PX}px`;
          if (!jump) {
            return html`<div
              class=${cls}
              role="listitem"
              data-index=${i}
              aria-posinset=${i + 1}
              aria-setsize=${list.total}
              aria-current=${isCurrent ? "true" : nothing}
              style=${style}
            >
              <div class="row-body">${this.renderRowContent(item, i, isCurrent, false)}</div>
            </div>`;
          }
          const busy = this._jumping === item.queueItemId;
          return html`<div
            class=${cls}
            role="listitem"
            data-index=${i}
            aria-posinset=${i + 1}
            aria-setsize=${list.total}
            aria-current=${isCurrent ? "true" : nothing}
            style=${style}
          >
            <button
              class="row-body ${busy ? "busy" : ""}"
              type="button"
              tabindex=${i === rovingAbs ? "0" : "-1"}
              aria-label=${this.rowLabel(item, i + 1, isCurrent)}
              aria-disabled=${isCurrent || busy ? "true" : "false"}
              @click=${() => void this.jump(item, i)}
              @focus=${() => {
                this._rovingId = item.queueItemId;
              }}
            >
              ${this.renderRowContent(item, i, isCurrent, true)}
            </button>
          </div>`;
        },
      )}
    </div>`;
  }

  /** Absolute index of the focus stop: the remembered row if shown, else the current one. */
  private rovingIndex(list: QueueList, from: number, to: number): number | undefined {
    if (to <= from) return undefined;
    const remembered = this._rovingId === undefined ? -1 : list.items.findIndex((item) => item.queueItemId === this._rovingId);
    const abs = remembered >= 0 ? list.start + remembered : -1;
    if (abs >= from && abs < to) return abs;
    const current = list.currentIndex;
    return current !== undefined && current >= from && current < to ? current : from;
  }

  private renderFull(list: QueueList) {
    const hass = this.hass;
    const jump = this.api?.queueCapabilities(this.playerId).jump ?? false;
    const earlier = earlierCount(list);
    const more = nextPage(list) !== undefined;
    const showEarlierLoad = this._expanded && list.start > 0;
    return html`<div
      class="scroll"
      @scroll=${this.onScroll}
      tabindex=${jump ? nothing : "0"}
      role=${jump ? nothing : "region"}
      aria-label=${jump ? nothing : t(hass, "title")}
    >
      ${earlier > 0
        ? html`<button class="earlier-toggle" type="button" aria-expanded=${this._expanded ? "true" : "false"} @click=${this.toggleEarlier}>
            <ha-icon icon=${this._expanded ? "mdi:chevron-down" : "mdi:chevron-right"}></ha-icon>
            <span>${t(hass, "earlier", { count: earlier })}</span>
          </button>`
        : nothing}
      ${showEarlierLoad
        ? html`<div class="list-start">
            <button
              class="text-btn quiet load-earlier"
              type="button"
              aria-disabled=${this._loadingEarlier ? "true" : "false"}
              @click=${() => void this.loadEarlier()}
            >
              <ha-icon icon="mdi:chevron-up"></ha-icon><span>${t(hass, this._loadingEarlier ? "loading.more" : "earlier.load")}</span>
            </button>
          </div>`
        : nothing}
      ${this.renderList(list, jump)}
      ${more
        ? html`<div class="list-end">
            <button
              class="text-btn more"
              type="button"
              aria-disabled=${this._loadingMore ? "true" : "false"}
              @click=${() => void this.loadMore()}
            >
              <ha-icon icon="mdi:chevron-down"></ha-icon><span>${t(hass, this._loadingMore ? "loading.more" : "more")}</span>
            </button>
          </div>`
        : nothing}
    </div>`;
  }

  private renderBody(stateObj: HassEntity) {
    const hass = this.hass;
    const name = playerName(hass, this.playerId!);
    if (!hasMaQueue(stateObj) || (this._status === "error" && errorReason(this._error) === "no_queue")) {
      const source = typeof stateObj.attributes.source === "string" && !hasMaQueue(stateObj) ? stateObj.attributes.source : undefined;
      const text = source ? t(hass, "external.text_source", { name, source }) : t(hass, "external.text", { name });
      return this.renderPlaceholder("mdi:playlist-remove", t(hass, "external.title"), text);
    }
    if (this._status === "error") {
      const action = html`<button class="text-btn retry" type="button" @click=${this.retry}>
        <ha-icon icon="mdi:refresh"></ha-icon><span>${t(hass, "retry")}</span>
      </button>`;
      return html`<div title=${rawError(this._error)}>
        ${this.renderPlaceholder(ICONS.error, t(hass, "error.title"), errorDetail(hass, this._error), action, "error")}
      </div>`;
    }
    // "none" only before the API is there; the first update starts the request.
    if (this._status !== "ready") return this.renderSkeleton();
    const info = this._info;
    if (!info || info.itemCount <= 0) return this.renderEmpty();
    return this._list ? this.renderFull(this._list) : this.renderBasic(info);
  }

  private renderEmpty() {
    const hass = this.hass;
    const action = this.config?.tabs.includes("search")
      ? html`<button class="text-btn to-search" type="button" @click=${() => this.ctx?.openTab("search")}>
          <ha-icon icon=${ICONS.search}></ha-icon><span>${t(hass, "empty.search")}</span>
        </button>`
      : nothing;
    return this.renderPlaceholder("mdi:playlist-music-outline", t(hass, "empty.title"), t(hass, "empty.text"), action);
  }

  protected override render() {
    const hass = this.hass;
    const id = this.playerId;
    if (!id) {
      return html`<div class="wrap">
        ${this.renderHead(undefined)} ${this.renderPlaceholder("mdi:speaker-off", t(hass, "no_player.title"), t(hass, "no_player.text"))}
      </div>`;
    }
    const stateObj = hass?.states[id];
    const name = playerName(hass, id);
    if (!stateObj || isUnavailableState(stateObj.state)) {
      return html`<div class="wrap">${this.renderHead(undefined)} ${this.renderPlaceholder("mdi:speaker-off", t(hass, "unavailable.title", { name }))}</div>`;
    }
    if (stateObj.state === "off") {
      return html`<div class="wrap">${this.renderHead(undefined)} ${this.renderPlaceholder("mdi:power-off", t(hass, "off.title", { name }))}</div>`;
    }
    return html`<div class="wrap">${this.renderHead(stateObj)} ${this.showNowPlaying ? this.renderNow(stateObj) : nothing} ${this.renderBody(stateObj)}</div>`;
  }

  protected override updated(changed: PropertyValues<this>): void {
    super.updated(changed);
    // A new height of the column shows more or fewer rows.
    const scroller = this.scroller() ?? undefined;
    if (scroller !== this.observedScroller && typeof ResizeObserver !== "undefined") {
      this.resizeObserver ??= new ResizeObserver(() => this.scheduleWindow());
      this.resizeObserver.disconnect();
      if (scroller) this.resizeObserver.observe(scroller);
      this.observedScroller = scroller;
    }
    if (this._list) this.syncWindow();
    this.revealRow();
  }

  static override styles = [placeholderStyles, iconButtonStyles, textButtonStyles, skeletonStyles, visuallyHidden, queueStyles];
}

if (!customElements.get(TAG)) customElements.define(TAG, MasshaQueue);

declare global {
  interface HTMLElementTagNameMap {
    "massha-queue": MasshaQueue;
  }
}
