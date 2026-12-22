// Lovelace entry point. Owns the selected speaker, view pool, menus and card sizing.

import { LitElement, css, nothing, html, unsafeCSS, type PropertyValues } from "lit";
import { styleMap } from "lit/directives/style-map.js";
import { MaApi } from "./api/ma.ts";
import type { MediaItem } from "./api/types.ts";
// Shared components are registered here so every view can use them.
import "./components/chip-row.ts";
import "./components/cover.ts";
import "./components/hint.ts";
import "./components/media-row.ts";
import "./components/slider.ts";
import type { MasshaHint } from "./components/hint.ts";
import { surfaceDefinition } from "./components/styles.ts";
import "./components/play-menu.ts";
import {
  MENU_CLOSE_EVENT,
  MENU_EVENT,
  OPEN_EVENT,
  PLAY_EVENT,
  type ItemEventDetail,
  type MenuActionId,
  type PlayEventDetail,
} from "./components/events.ts";
import { resolveMaUsername, validateConfig } from "./config.ts";
import { EDITOR_TAG } from "./editor/editor.ts";
import {
  getMediaAvailability,
  onMediaAvailability,
  peekMediaAvailability,
  type MediaAvailability,
} from "./core/media-availability.ts";
import { defaultPlayer, findFavoriteButton, getPlayers, resolveConfigEntryId } from "./core/players.ts";
import { t } from "./i18n/common.ts";
import { setLocaleAttributes } from "./i18n/languages.ts";
import { LAYOUT_TAG, type MasshaPanelLayout } from "./panel/layout.ts";
import { activeIn } from "./panel/layout/focus.ts";
import { isColumnsMode, pickMode, type LayoutMode } from "./panel/layout/mode.ts";
import {
  MIN_HEIGHT_PX,
  cardGridOptions,
  cardHeight,
  cardSize,
  computeGridSize,
  configGridOptions,
  nextSizeWidth,
  type CardHeight,
  type GridOptions,
  type SizeInputs,
} from "./panel/layout/size.ts";
import { visibleNavItems } from "./panel/layout/nav.ts";
import { ViewPool } from "./panel/layout/pool.ts";
import { MINI_PLAYER_HEIGHT_PX, NAV_BAR_HEIGHT_PX, PLAYER_BAR_MIN_HEIGHT_PX } from "./panel/layout/styles.ts";
import "./views/library.ts";
import "./views/search.ts";
import "./views/speakers.ts";
import { NAV_IDS } from "./types.ts";
import type {
  CardContext,
  HomeAssistant,
  MasshaCardConfig,
  NotifyLevel,
  PanelNavId,
  ResolvedConfig,
  TabId,
  TabParams,
} from "./types.ts";

export const CARD_TAG = "massha-card";
export const CARD_VERSION = "0.2.0";

/** Hints float this far above the bottom edge: 12 px above the player bar (wide, tablet). */
const PANEL_HINT_BOTTOM_PX = PLAYER_BAR_MIN_HEIGHT_PX + 12;
/** On the phone: 12 px above the mini player and the navigation bar. */
const PHONE_HINT_BOTTOM_PX = MINI_PLAYER_HEIGHT_PX + NAV_BAR_HEIGHT_PX + 12;

/**
 * Measures Home Assistant's toolbar as hui-root places the view below it (`--header-height`, by
 * default 56 px, plus the safe area at the top). Hidden, without size in the layout. One extra
 * pixel tells a toolbar of 0 px (kiosk) from a probe that is not laid out (hidden card): 0.
 */
const HEADER_PROBE_STYLE =
  "position:absolute;top:0;left:0;width:0;overflow:hidden;visibility:hidden;pointer-events:none;" +
  "height:calc(var(--header-height, 56px) + var(--safe-area-inset-top, 0px) + 1px)";

/** Availability source shared by the shell and the preview. */
export const mediaAvailabilitySource = {
  get: getMediaAvailability,
  peek: peekMediaAvailability,
  on: onMediaAvailability,
};

function isNavId(id: TabId): id is PanelNavId {
  return (NAV_IDS as readonly string[]).includes(id);
}

/** True when a hass update touches something the card shows. */
export function hassChangeIsRelevant(
  previous: HomeAssistant | undefined,
  next: HomeAssistant | undefined,
  entityIds: readonly string[],
): boolean {
  if (!previous || !next) return previous !== next;
  if (previous.entities !== next.entities || previous.devices !== next.devices) return true;
  // Service descriptions decide the queue modes (core/capabilities.ts); the frontend may load them late.
  if (previous.services !== next.services) return true;
  if (previous.locale?.language !== next.locale?.language || previous.language !== next.language) return true;
  if (previous.themes?.darkMode !== next.themes?.darkMode) return true;
  return entityIds.some((id) => previous.states[id] !== next.states[id]);
}

export class MasshaCard extends LitElement {
  static override properties = {
    hass: { attribute: false },
    _config: { state: true },
    _playerId: { state: true },
    _params: { state: true },
    _menuItem: { state: true },
    _menuActions: { state: true },
    _mode: { state: true },
    _nav: { state: true },
    _availability: { state: true },
    _sizeWidth: { state: true },
    _viewportHeight: { state: true },
    _headerHeight: { state: true },
    layout: { attribute: false },
    isPanel: { attribute: false },
  };

  declare hass: HomeAssistant | undefined;
  declare _config: ResolvedConfig | undefined;
  declare _playerId: string | undefined;
  declare _params: Partial<Record<TabId, TabParams>>;
  declare _menuItem: MediaItem | undefined;
  declare _menuActions: readonly MenuActionId[] | undefined;
  /** Current layout mode. */
  declare _mode: LayoutMode | undefined;
  /** Selected navigation entry (undefined: the start entry). */
  declare _nav: PanelNavId | undefined;
  /** Radio and audiobooks in Music Assistant (undefined: not known yet, both hidden). */
  declare _availability: MediaAvailability | undefined;
  /** Width the own height follows (px; changes below 24 px are ignored, size.ts). */
  declare _sizeWidth: number | undefined;
  /** window.innerHeight (px). */
  declare _viewportHeight: number | undefined;
  /** Toolbar of Home Assistant (px), measured; undefined: 56 px. */
  declare _headerHeight: number | undefined;
  /** Set by Home Assistant's hui-card: "panel" in a panel view, "grid" in a section. */
  declare layout: string | undefined;
  /** Older Home Assistant releases: true in a panel view. */
  declare isPanel: boolean | undefined;

  /** API instance handed to every view; always reads the latest hass. */
  readonly api: MaApi;
  /** Stable context handed to every view. */
  readonly ctx: CardContext;
  /** View elements, kept across layout modes. */
  readonly pool = new ViewPool();

  private renderedHass: HomeAssistant | undefined;
  private relevantIds: string[] = [];
  private relevantFor?: { entities?: HomeAssistant["entities"]; config?: ResolvedConfig; players: string };
  private menuOpener: HTMLElement | undefined;
  /** An open request moved to another view while the focus was in the card. */
  private refocusPanel = false;
  /** The full-card player opens once the layout is there (default_tab: now_playing). */
  private pendingFullscreen = false;
  /** Measured content width of the host (px); undefined before the first measurement. */
  private width: number | undefined;
  private resizeObserver: ResizeObserver | undefined;
  private modeFrame: number | undefined;
  /** The window changed: read its height (and the toolbar) in the next frame. */
  private viewportDirty = false;
  private headerProbe: HTMLElement | undefined;
  private readonly onWindowResize = (): void => {
    this.viewportDirty = true;
    this.scheduleMode();
  };
  private navCache?: Partial<MediaAvailability> & { tabs: readonly PanelNavId[]; items: PanelNavId[] };
  private offAvailability: (() => void) | undefined;
  private availabilityAsked = false;

  constructor() {
    super();
    this._params = {};
    this.api = new MaApi({
      hass: () => this.hass,
      configEntryId: () => resolveConfigEntryId(this.hass, this.players(), this._config?.config_entry_id),
      // The MA user mapped to the current HA user (config `ma_users`); undefined without one.
      maUsername: () => resolveMaUsername(this.hass, this._config?.ma_users),
      notify: (text, level) => this.notify(text, level),
    });
    this.ctx = Object.freeze({
      selectPlayer: (id: string) => this.selectPlayer(id),
      openTab: (tab: TabId, params?: TabParams) => this.openTab(tab, params),
      notify: (text: string, level?: NotifyLevel) => this.notify(text, level),
    });
    this.addEventListener(PLAY_EVENT, (ev) => this.onPlay(ev));
    this.addEventListener(OPEN_EVENT, (ev) => this.onOpen(ev));
    this.addEventListener(MENU_EVENT, (ev) => this.onMenu(ev));
    this.addEventListener(MENU_CLOSE_EVENT, () => this.closeMenu());
  }

  /* ---------------------------------------------------------------- */
  /* Lovelace card API                                                 */
  /* ---------------------------------------------------------------- */

  setConfig(config: MasshaCardConfig): void {
    const resolved = validateConfig(config);
    const previous = this._config;
    this._config = resolved;
    // A new start view (first config, or changed in the editor) starts there.
    if (!previous || previous.default_tab !== resolved.default_tab) {
      this._nav = undefined;
      this.pendingFullscreen = resolved.default_tab === "now_playing";
    }
    this.updateMode();
  }

  /** New card in the dashboard editor: a playing player, else the first available one. */
  static getStubConfig(hass?: HomeAssistant): Partial<MasshaCardConfig> {
    const first = defaultPlayer(hass, getPlayers(hass));
    return first ? { entity: first } : {};
  }

  /** Visual editor: <massha-card-editor> renders Home Assistant's ha-form (src/editor/). */
  static getConfigElement(): HTMLElement {
    return document.createElement(EDITOR_TAG);
  }

  /**
   * Masonry view and the layout editor of a section (rows of 50 px): the card's height, see
   * cardHeight(); unmeasured with a typical width of the mode.
   */
  getCardSize(): number {
    const inputs = this.sizeInputs();
    return cardSize(cardHeight(inputs), inputs);
  }

  /**
   * Sections view (hui-grid-section): the full width of the section, at least one section column
   * (12 grid columns); the height of its own (`rows: "auto"`, it follows the width), at least 6
   * rows when the dashboard sets rows. The dashboard's `grid_options` win (hui-card mixes them
   * over these).
   */
  getGridOptions(): GridOptions {
    return cardGridOptions();
  }

  /* ---------------------------------------------------------------- */
  /* Shared state                                                      */
  /* ---------------------------------------------------------------- */

  /** Players offered by the card (configured list or all MA speakers). */
  players(): readonly string[] {
    return getPlayers(this.hass, this._config?.players);
  }

  get playerId(): string | undefined {
    return this._playerId;
  }

  /** Current layout mode: phone, tablet or wide. */
  get mode(): LayoutMode {
    return this._mode ?? pickMode(this._config?.layout ?? "auto", this.width, undefined);
  }

  /**
   * Navigation entries shown now: the configured ones, radio and audiobooks only while Music
   * Assistant offers them. The same array while nothing changes.
   */
  get navItems(): PanelNavId[] {
    const tabs = this._config?.tabs ?? [];
    const availability = this._availability;
    const cache = this.navCache;
    if (cache && cache.tabs === tabs && cache.radio === availability?.radio && cache.audiobooks === availability?.audiobooks) return cache.items;
    const items = visibleNavItems(tabs, availability);
    this.navCache = { tabs, radio: availability?.radio, audiobooks: availability?.audiobooks, items };
    return items;
  }

  /**
   * Entry shown in the content area: the chosen one while it is visible, else Discover (an entry
   * that is no longer available falls back there); at the start `default_tab`.
   */
  get panelNav(): PanelNavId | undefined {
    const config = this._config;
    if (!config) return undefined;
    const items = this.navItems;
    const fallback = items.includes("discover") ? "discover" : items[0];
    if (this._nav) return items.includes(this._nav) ? this._nav : fallback;
    const start = config.default_tab;
    if (start !== "now_playing" && items.includes(start)) return start;
    return fallback;
  }

  /** True while the full-card player is open. */
  get fullscreenOpen(): boolean {
    return this.layoutElement()?.fullscreenOpen ?? false;
  }

  /** True in a panel view of Home Assistant (the card fills its height). */
  get inPanelView(): boolean {
    return this.layout === "panel" || this.isPanel === true;
  }

  /**
   * True when the dashboard gives the card its height: a panel view, or a section where the
   * card has a fixed number of rows (`grid_options.rows`, else `layout_options.grid_rows`).
   */
  get fillsContainer(): boolean {
    return this.height.fill;
  }

  /** Rows of the card in a section, as hui-grid-section computes them (undefined: not in a section). */
  get gridRows(): number | "auto" | undefined {
    if (this.layout !== "grid") return undefined;
    return computeGridSize(this.getGridOptions(), configGridOptions(this._config as Record<string, unknown> | undefined)).rows;
  }

  /** What decides the height now, and the height (src/panel/layout/size.ts). */
  get height(): CardHeight {
    return cardHeight(this.sizeInputs());
  }

  private sizeInputs(): SizeInputs {
    const viewport = this._viewportHeight ?? (typeof window !== "undefined" ? window.innerHeight : undefined);
    return {
      mode: this.mode,
      width: this._sizeWidth ?? this.width,
      viewportHeight: viewport,
      headerHeight: this._headerHeight,
      panelView: this.inPanelView,
      rows: this.gridRows,
      panelHeight: this._config?.panel_height,
    };
  }

  selectPlayer(id: string): void {
    if (typeof id === "string" && id.startsWith("media_player.")) this._playerId = id;
  }

  /**
   * ctx.openTab(): a navigation entry switches the content area (and closes the full-card
   * player, so the view can be seen); now_playing opens the full-card player, speakers the
   * speaker panel. Hidden or unavailable entries are not opened.
   */
  openTab(tab: TabId, params?: TabParams): void {
    const config = this._config;
    if (!config) return;
    if (isNavId(tab)) {
      if (!this.navItems.includes(tab)) return;
      if (params !== undefined) this._params = { ...this._params, [tab]: params };
      this._nav = tab;
      const layout = this.layoutElement();
      if (layout?.fullscreenOpen) {
        if (activeIn(this.shadowRoot)) this.refocusPanel = true;
        layout.closeFullscreen(false);
      }
      return;
    }
    if (params !== undefined) this._params = { ...this._params, [tab]: params };
    const layout = this.layoutElement();
    if (tab === "now_playing") {
      if (layout) layout.openFullscreen();
      else this.pendingFullscreen = true;
    } else if (tab === "speakers") {
      layout?.openSpeakers();
    }
  }

  private layoutElement(): MasshaPanelLayout | undefined {
    return this.renderRoot?.querySelector<MasshaPanelLayout>(LAYOUT_TAG) ?? undefined;
  }

  notify(text: string, level: NotifyLevel = "info"): void {
    const hint = this.renderRoot?.querySelector<MasshaHint>("massha-hint");
    hint?.show(text, level);
  }

  /* ---------------------------------------------------------------- */
  /* Events from rows and menus                                        */
  /* ---------------------------------------------------------------- */

  private onPlay(ev: CustomEvent<PlayEventDetail>): void {
    const detail = ev.detail;
    if (!detail?.item) return;
    ev.stopPropagation();
    void this.api.playMedia(this._playerId, detail.item, detail.options ?? { enqueue: "play" });
  }

  private onOpen(ev: CustomEvent<ItemEventDetail>): void {
    const item = ev.detail?.item;
    if (!item) return;
    ev.stopPropagation();
    const nav = this.panelNav;
    // Folders open their albums, playlists and artists in place, so Back leads to the folder.
    const view = nav === "folders" ? nav
      : item.mediaType === "playlist" && (nav === "playlists" || !this.navItems.includes("library")) ? "playlists" : "library";
    // Focus anywhere in the card, the play menu included ("Open" in the menu).
    if (nav !== view && activeIn(this.shadowRoot)) this.refocusPanel = true;
    this.openTab(view, { open: { uri: item.uri, mediaType: item.mediaType, name: item.name, item } });
  }

  private onMenu(ev: CustomEvent<ItemEventDetail>): void {
    if (!ev.detail?.item) return;
    ev.stopPropagation();
    // The control that fired the event (the ⋮ or the main button of a row) gets the focus back.
    const origin = ev.composedPath()[0];
    const previous = this.menuOpener;
    this.menuOpener = origin instanceof HTMLElement ? origin : undefined;
    if (previous && previous !== this.menuOpener) setExpanded(previous, false);
    if (this.menuOpener) setExpanded(this.menuOpener, true);
    this._menuItem = ev.detail.item;
    this._menuActions = ev.detail.actions;
  }

  private closeMenu(): void {
    if (!this._menuItem) return;
    this._menuItem = undefined;
    this._menuActions = undefined;
    const opener = this.menuOpener;
    this.menuOpener = undefined;
    if (opener) setExpanded(opener, false);
    void this.updateComplete.then(() => {
      // Only where the focus went down with the menu (a view may have placed it meanwhile).
      if (opener?.isConnected && !this.focusInCard()) opener.focus();
    });
  }

  /** True when the focus is on a control of the card (the closing play menu does not count). */
  private focusInCard(): boolean {
    const active = activeIn(this.shadowRoot);
    return Boolean(active) && active?.localName !== "massha-play-menu";
  }

  /* ---------------------------------------------------------------- */
  /* Layout mode                                                       */
  /* ---------------------------------------------------------------- */

  override connectedCallback(): void {
    super.connectedCallback();
    // Measure at once, so the card starts in the right layout (no phone first frame).
    const width = typeof this.getBoundingClientRect === "function" ? this.getBoundingClientRect().width : 0;
    if (width > 0) this.width = width;
    // The window and the toolbar now as well: the first frame has the right height.
    this.readViewport();
    this.updateMode();
    this.watchAvailability();
    if (typeof window !== "undefined") {
      window.addEventListener("resize", this.onWindowResize, { passive: true });
      window.visualViewport?.addEventListener("resize", this.onWindowResize, { passive: true });
    }
    const Observer = (globalThis as { ResizeObserver?: typeof ResizeObserver }).ResizeObserver;
    if (!Observer || this.resizeObserver) return;
    this.resizeObserver = new Observer((entries) => {
      const entry = entries[entries.length - 1];
      if (!entry) return;
      const box = entry.contentBoxSize?.[0];
      const next = box ? box.inlineSize : entry.contentRect.width;
      // Only the width counts: a report of the card's own new height changes nothing (no loop).
      if (next === this.width) return;
      this.width = next;
      this.scheduleMode();
    });
    this.resizeObserver.observe(this);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.offAvailability?.();
    this.offAvailability = undefined;
    this.resizeObserver?.disconnect();
    this.resizeObserver = undefined;
    if (typeof window !== "undefined") {
      window.removeEventListener("resize", this.onWindowResize);
      window.visualViewport?.removeEventListener("resize", this.onWindowResize);
    }
    if (this.modeFrame !== undefined) cancelAnimationFrame(this.modeFrame);
    this.modeFrame = undefined;
  }

  /**
   * Window height and toolbar (px). The toolbar is measured with a hidden probe in the shadow root
   * (`--header-height` may be any CSS length); without a layout (hidden card, tests) it stays
   * unknown (56 px).
   */
  private readViewport(): void {
    this.viewportDirty = false;
    if (typeof window === "undefined") return;
    const height = window.innerHeight;
    if (Number.isFinite(height) && height > 0 && height !== this._viewportHeight) this._viewportHeight = height;
    const probe = this.ensureHeaderProbe();
    if (!probe) return;
    const measured = probe.getBoundingClientRect().height;
    if (!Number.isFinite(measured) || measured < 1) return;
    const header = measured - 1;
    if (header !== this._headerHeight) this._headerHeight = header;
  }

  private ensureHeaderProbe(): HTMLElement | undefined {
    const root = this.renderRoot as ShadowRoot | undefined;
    if (!root || typeof document === "undefined") return undefined;
    if (!this.headerProbe) {
      const probe = document.createElement("div");
      probe.className = "header-probe";
      probe.setAttribute("aria-hidden", "true");
      probe.setAttribute("style", HEADER_PROBE_STYLE);
      this.headerProbe = probe;
    }
    // Outside Lit's template (Lit only adds after existing children), placed once.
    if (this.headerProbe.parentNode !== root) root.prepend(this.headerProbe);
    return this.headerProbe;
  }

  /**
   * The new mode and height are applied in the next frame, outside the ResizeObserver callback:
   * they change the card's height, which would otherwise end the observer loop with an error.
   * Several reports in one frame (width, window) count as one.
   */
  private scheduleMode(): void {
    if (this.modeFrame !== undefined) return;
    this.modeFrame = requestAnimationFrame(() => {
      this.modeFrame = undefined;
      if (this.viewportDirty) this.readViewport();
      this.updateMode();
    });
  }

  /**
   * Applies the mode for the current setting and width (with hysteresis), and the width the
   * height follows (changes of 24 px and more, or a new mode).
   */
  private updateMode(): void {
    const next = pickMode(this._config?.layout ?? "auto", this.width, this._mode);
    const sizeWidth = nextSizeWidth(this._sizeWidth, this.width, next !== this._mode);
    if (sizeWidth !== this._sizeWidth) this._sizeWidth = sizeWidth;
    if (next === this._mode) return;
    const previous = this._mode;
    // Phone ↔ columns moves the navigation: a focus there goes to the view (it stays in the view).
    if (previous !== undefined && isColumnsMode(previous) !== isColumnsMode(next) && activeIn(this.shadowRoot)) {
      this.refocusPanel = true;
    }
    this._mode = next;
  }

  /* ---------------------------------------------------------------- */
  /* Radio and audiobooks                                 */
  /* ---------------------------------------------------------------- */

  /** Last known value at once (first frame), then every change while connected. */
  private watchAvailability(): void {
    const source = mediaAvailabilitySource;
    this._availability ??= source.peek(this.api);
    this.offAvailability ??= source.on(this.api, (value) => {
      this._availability = value;
    });
  }

  /** Asks once per card, as soon as hass and the configuration are there. */
  private askAvailability(): void {
    if (this.availabilityAsked || !this.hass || !this._config) return;
    this.availabilityAsked = true;
    mediaAvailabilitySource
      .get(this.api)
      .then((value) => {
        this._availability = value;
      })
      .catch(() => {
        // Unknown: radio and audiobooks stay hidden.
      });
  }

  /* ---------------------------------------------------------------- */
  /* Update cycle                                                      */
  /* ---------------------------------------------------------------- */

  private refreshRelevantIds(): void {
    const hass = this.hass;
    const players = this.players();
    const key = { entities: hass?.entities, config: this._config, players: players.join("|") };
    if (
      this.relevantFor &&
      this.relevantFor.entities === key.entities &&
      this.relevantFor.config === key.config &&
      this.relevantFor.players === key.players
    ) {
      return;
    }
    const ids = new Set<string>(players);
    if (this._playerId) ids.add(this._playerId);
    for (const id of players) {
      const button = findFavoriteButton(hass, id);
      if (button) ids.add(button);
    }
    this.relevantIds = [...ids];
    this.relevantFor = key;
  }

  protected override shouldUpdate(changed: PropertyValues<this>): boolean {
    if (!this._config) return false;
    if (changed.size === 1 && changed.has("hass") && this.renderedHass) {
      this.refreshRelevantIds();
      return hassChangeIsRelevant(this.renderedHass, this.hass, this.relevantIds);
    }
    return true;
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (!this.lang || changed.has("hass")) setLocaleAttributes(this, this.hass);
    if (changed.has("hass") || changed.has("_config") || changed.has("_playerId")) {
      const players = this.players();
      const current = this._playerId;
      const valid = current !== undefined && (players.includes(current) || (!this._config?.players && Boolean(this.hass?.states[current])));
      if (!valid) {
        const fallback = defaultPlayer(this.hass, players, this._config?.entity);
        if (fallback !== current) this._playerId = fallback;
      }
      this.relevantFor = undefined;
      this.refreshRelevantIds();
    }
    this.askAvailability();
    // An open entry that is no longer shown (radio gone, tabs changed) falls back to Discover for
    // good; it does not come back by itself when the entry returns.
    if ((changed.has("_availability") || changed.has("_config")) && this._nav && !this.navItems.includes(this._nav)) {
      this._nav = this.panelNav;
    }
    this.renderedHass = this.hass;
  }

  protected override updated(): void {
    const layout = this.layoutElement();
    if (!layout) return;
    if (this.pendingFullscreen) {
      this.pendingFullscreen = false;
      layout.openFullscreen();
    }
    if (!this.refocusPanel) return;
    this.refocusPanel = false;
    void layout.updateComplete.then(() => {
      if (layout.isConnected && !this.focusInCard()) layout.focusContent();
    });
  }

  protected override render() {
    const config = this._config;
    if (!config) return nothing;
    const hass = this.hass;
    const modal = this._menuItem !== undefined;
    const mode = this.mode;
    const height = this.height;
    const fill = height.fill;
    // Without a height from the dashboard the card has its own; styleMap sets it as a custom
    // property, so the value cannot reach other declarations.
    const style = fill || !height.css ? nothing : styleMap({ "--massha-card-height": height.css });
    return html`
      <ha-card class="${mode}${fill ? " fill" : ""}" ?panel-view=${height.source === "panel-view"} style=${style}>
        <massha-panel-layout
          .hass=${hass}
          .config=${config}
          .playerId=${this._playerId}
          .api=${this.api}
          .ctx=${this.ctx}
          .mode=${mode}
          .nav=${this.panelNav}
          .navItems=${this.navItems}
          .pool=${this.pool}
          .tabParams=${this._params}
          ?inert=${modal}
        ></massha-panel-layout>
        <massha-play-menu
          .item=${this._menuItem}
          .actions=${this._menuActions}
          .hass=${hass}
          .api=${this.api}
          .playerId=${this._playerId}
          .ctx=${this.ctx}
        ></massha-play-menu>
        <massha-hint></massha-hint>
      </ha-card>
    `;
  }

  static override styles = css`
    :host {
      display: block;
      /* Containing block of the toolbar probe (readViewport()). */
      position: relative;
      height: 100%;
    }
    ha-card {
      position: relative;
      display: flex;
      flex-direction: column;
      height: var(--massha-card-height);
      min-height: ${unsafeCSS(MIN_HEIGHT_PX)}px;
      box-sizing: border-box;
      overflow: hidden;
      container-type: inline-size;
      color: var(--primary-text-color);
      /* Shared surface color (search field, chips, placeholders, rows, menus, hint). */
      --massha-surface: ${surfaceDefinition};
      /* Left/right edge of the content; the layout sets it per mode. */
      --massha-gutter: 12px;
    }
    /* The dashboard gives the height (panel view, section with fixed rows): fill it exactly. */
    ha-card.fill {
      height: 100%;
      min-height: 0;
    }
    /* The HA panel ends above the system gesture area. Extend the surface, not the controls. */
    ha-card[panel-view] {
      --massha-panel-inset: var(--view-container-inset-bottom, var(--safe-area-inset-bottom, 0px));
      height: calc(100% + var(--massha-panel-inset));
      padding-bottom: var(--massha-panel-inset);
    }
    /* Absolutely positioned overlays use the padding box, unlike the layout in normal flow. */
    ha-card[panel-view] > :is(massha-play-menu, massha-hint) {
      margin-bottom: var(--massha-panel-inset);
    }
    massha-panel-layout {
      flex: 1 1 0;
      min-height: 0;
    }
    /* Hints float above the player bar, on the phone above mini player and navigation. */
    massha-hint {
      bottom: ${unsafeCSS(PANEL_HINT_BOTTOM_PX)}px;
    }
    ha-card.phone massha-hint {
      bottom: ${unsafeCSS(PHONE_HINT_BOTTOM_PX)}px;
    }
  `;
}

/** Mirrors an open menu on a menu button (aria-haspopup) as aria-expanded. */
function setExpanded(el: HTMLElement, open: boolean): void {
  if (el.hasAttribute("aria-haspopup")) el.setAttribute("aria-expanded", open ? "true" : "false");
}

if (!customElements.get(CARD_TAG)) customElements.define(CARD_TAG, MasshaCard);

interface CustomCardEntry {
  type: string;
  name: string;
  description?: string;
  preview?: boolean;
  documentationURL?: string;
}

declare global {
  interface Window {
    customCards?: CustomCardEntry[];
  }
  interface HTMLElementTagNameMap {
    "massha-card": MasshaCard;
  }
}

if (typeof window !== "undefined") {
  window.customCards = window.customCards ?? [];
  if (!window.customCards.some((card) => card.type === CARD_TAG)) {
    window.customCards.push({
      type: CARD_TAG,
      name: t(undefined, "card.name"),
      description: t(undefined, "card.description"),
      preview: false,
      documentationURL: "https://github.com/agrestisdavid/massha-card",
    });
  }
  console.info(`${CARD_TAG} ${CARD_VERSION}`);
}
