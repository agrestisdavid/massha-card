// Responsive navigation shell. Keeps content views mounted across layout changes and manages modal focus.

import { html, nothing, type PropertyValues } from "lit";
import { FULLSCREEN_EVENT, SPEAKERS_EVENT, type ToggleEventDetail } from "../components/events.ts";
import { ICONS } from "../components/icons.ts";
import { MasshaPanel } from "../components/panel.ts";
import { t } from "../i18n/panel.ts";
import type { PanelNavId, PanelProps, TabId, TabParams } from "../types.ts";
import "../views/audiobooks.ts";
import "../views/discover.ts";
import "../views/favorites.ts";
import "../views/folders.ts";
import { containsDeep, deepActiveElement, tabStops } from "./layout/focus.ts";
import type { LayoutMode } from "./layout/mode.ts";
import { MORE_ICON, NAV_ICONS, navigateTo, splitPhoneNav } from "./layout/nav.ts";
import { applyPanelProps, type ViewPool } from "./layout/pool.ts";
import { layoutStyles } from "./layout/styles.ts";
import "./now-playing-full.ts";
import "./player-bar.ts";
import "./queue.ts";
import "../views/radio.ts";

export const LAYOUT_TAG = "massha-panel-layout";

/** Waits for a Lit element (if it is one) to finish its update. */
async function updated(el: Element | undefined): Promise<void> {
  await (el as { updateComplete?: Promise<unknown> } | undefined)?.updateComplete;
}

/** Moves the focus into a container whose stops are `stops`: Tab and Shift+Tab wrap around. */
function trapTab(ev: KeyboardEvent, container: Element | null): void {
  if (ev.key !== "Tab" || !container) return;
  const stops = tabStops(container);
  if (stops.length === 0) return;
  const active = deepActiveElement();
  const index = stops.findIndex((el) => el === active || containsDeep(el, active ?? null));
  let next: HTMLElement | undefined;
  if (ev.shiftKey && index <= 0) next = stops[stops.length - 1];
  else if (!ev.shiftKey && (index === -1 || index === stops.length - 1)) next = stops[0];
  if (!next) return;
  ev.preventDefault();
  next.focus();
}

export class MasshaPanelLayout extends MasshaPanel {
  static override properties = {
    ...MasshaPanel.properties,
    mode: { reflect: true },
    nav: { attribute: false },
    navItems: { attribute: false },
    pool: { attribute: false },
    tabParams: { attribute: false },
    _speakersOpen: { state: true },
    _fullscreen: { state: true },
    _moreOpen: { state: true },
    _navFolded: { state: true },
    _queueFolded: { state: true },
  };

  static override styles = layoutStyles;

  /** phone, tablet or wide. Reflected as attribute. */
  declare mode: LayoutMode;
  /** Selected navigation entry (owned by the card). */
  declare nav: PanelNavId | undefined;
  /** Visible navigation entries, in order. */
  declare navItems: readonly PanelNavId[];
  /** View elements, kept across modes. */
  declare pool: ViewPool | undefined;
  /** Parameters of the last ctx.openTab() per view (owned by the card). */
  declare tabParams: Partial<Record<TabId, TabParams>> | undefined;
  /** Speaker panel open. */
  declare _speakersOpen: boolean;
  /** Full-card player open. */
  declare _fullscreen: boolean;
  /** "More" sheet of the phone navigation open. */
  declare _moreOpen: boolean;
  private declare _navFolded: boolean;
  private declare _queueFolded: boolean;

  private speakersOpener: HTMLElement | undefined;
  private fullscreenOpener: HTMLElement | undefined;
  private moreOpener: HTMLElement | undefined;
  private queueElement?: HTMLElementTagNameMap["massha-queue"];

  constructor() {
    super();
    this.mode = "wide";
    this.navItems = [];
    this._speakersOpen = false;
    this._fullscreen = false;
    this._moreOpen = false;
    this._navFolded = false;
    this._queueFolded = false;
    this.addEventListener(SPEAKERS_EVENT, (ev) => this.onSpeakersEvent(ev));
    this.addEventListener(FULLSCREEN_EVENT, (ev) => this.onFullscreenEvent(ev));
    this.addEventListener("keydown", (ev) => this.onKeyDown(ev));
  }

  /* ---------------------------------------------------------------- */
  /* Public API (used by the card for ctx.openTab)                     */
  /* ---------------------------------------------------------------- */

  /** True while the speaker panel is open. */
  get speakersOpen(): boolean {
    return this._speakersOpen;
  }

  /** True while the full-card player is open. */
  get fullscreenOpen(): boolean {
    return this._fullscreen;
  }

  /**
   * Opens the full-card player. The focus moves into it when an opener is given or the focus
   * was in the layout (not at the start of the card, default_tab: now_playing).
   */
  openFullscreen(opener?: HTMLElement): void {
    if (this._fullscreen) return;
    const focus = Boolean(opener) || this.focusInside();
    this.fullscreenOpener = opener ?? deepActiveElement();
    this._fullscreen = true;
    if (focus) void this.focusFullscreen();
  }

  /**
   * Closes the full-card player. With `restoreFocus` the focus returns to its opener when it
   * was inside the player (or nowhere).
   */
  closeFullscreen(restoreFocus = true): void {
    if (!this._fullscreen) return;
    const restore = restoreFocus && (this.focusIn(".full") || !deepActiveElement());
    this._fullscreen = false;
    const opener = this.fullscreenOpener;
    this.fullscreenOpener = undefined;
    if (!restore) return;
    void this.updateComplete.then(() => {
      if (opener?.isConnected) opener.focus();
    });
  }

  /** Opens the speaker panel; the focus moves to its first control. */
  openSpeakers(opener?: HTMLElement): void {
    if (this._speakersOpen) return;
    this.speakersOpener = opener ?? deepActiveElement();
    this._speakersOpen = true;
    void this.focusSheet();
  }

  /** Closes the speaker panel; the focus returns to its opener. */
  closeSpeakers(): void {
    if (!this._speakersOpen) return;
    this._speakersOpen = false;
    const opener = this.speakersOpener;
    this.speakersOpener = undefined;
    void this.updateComplete.then(() => {
      if (opener?.isConnected) opener.focus();
    });
  }

  /** Opens the "More" sheet (phone); the focus moves to its first entry. */
  openMore(opener?: HTMLElement): void {
    if (this._moreOpen || this.mode !== "phone") return;
    this.moreOpener = opener ?? deepActiveElement();
    this._moreOpen = true;
    void this.updateComplete.then(() => {
      if (this._moreOpen) this.renderRoot.querySelector<HTMLElement>(".more .more-item")?.focus();
    });
  }

  /** Closes the "More" sheet; with `restoreFocus` the focus returns to the "More" button. */
  closeMore(restoreFocus = true): void {
    if (!this._moreOpen) return;
    this._moreOpen = false;
    const opener = this.moreOpener;
    this.moreOpener = undefined;
    if (!restoreFocus) return;
    void this.updateComplete.then(() => {
      if (opener?.isConnected) opener.focus();
    });
  }

  /** An entry of the "More" sheet: show its view; the focus goes to the view. */
  private chooseMore(id: PanelNavId): void {
    this.closeMore(false);
    this.ctx?.openTab(id);
    this.focusContent();
  }

  /**
   * Focuses the content view (its own focus(): search field, library back button or chips); a
   * view without a focus target leaves it on the content area itself (a landmark, tabindex -1).
   */
  focusContent(): void {
    void this.updateComplete.then(async () => {
      const view = this.renderRoot.querySelector<HTMLElement>(".content > *");
      await updated(view ?? undefined);
      if (view?.isConnected) view.focus();
      if (!this.focusIn(".content")) this.renderRoot.querySelector<HTMLElement>(".content")?.focus({ preventScroll: true });
    });
  }

  /* ---------------------------------------------------------------- */
  /* Events                                                            */
  /* ---------------------------------------------------------------- */

  private origin(ev: Event): HTMLElement | undefined {
    const origin = ev.composedPath()[0];
    return origin instanceof HTMLElement ? origin : undefined;
  }

  private onSpeakersEvent(ev: CustomEvent<ToggleEventDetail>): void {
    ev.stopPropagation();
    const open = ev.detail?.open ?? !this._speakersOpen;
    if (open) this.openSpeakers(this.origin(ev));
    else this.closeSpeakers();
  }

  private onFullscreenEvent(ev: CustomEvent<ToggleEventDetail>): void {
    ev.stopPropagation();
    const open = ev.detail?.open ?? !this._fullscreen;
    if (open) this.openFullscreen(this.origin(ev));
    else this.closeFullscreen();
  }

  private onKeyDown(ev: KeyboardEvent): void {
    if (ev.key !== "Escape" || ev.defaultPrevented) return;
    if (this._speakersOpen) {
      ev.preventDefault();
      ev.stopPropagation();
      this.closeSpeakers();
    } else if (this._moreOpen) {
      ev.preventDefault();
      ev.stopPropagation();
      this.closeMore();
    } else if (this._fullscreen) {
      ev.preventDefault();
      ev.stopPropagation();
      this.closeFullscreen();
    }
  }

  private onHomeClick(ev: MouseEvent, path: string): void {
    // New tab, new window, download: the browser's own handling of the link.
    if (ev.defaultPrevented || ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
    ev.preventDefault();
    navigateTo(path);
  }

  private async focusSheet(): Promise<void> {
    await this.updateComplete;
    const view = this.renderRoot.querySelector<HTMLElement>(".speakers .sheet-body > *");
    await updated(view ?? undefined);
    if (!this._speakersOpen) return;
    const body = this.renderRoot.querySelector<HTMLElement>(".speakers .sheet-body");
    const first = body ? tabStops(body)[0] : undefined;
    (first ?? this.renderRoot.querySelector<HTMLElement>(".speakers .close"))?.focus();
  }

  /** Into the full-card player: its focusInitial(), else its first stop, else the overlay. */
  private async focusFullscreen(): Promise<void> {
    await this.updateComplete;
    const player = this.renderRoot.querySelector<HTMLElementTagNameMap["massha-now-playing-full"]>(".full > *");
    await updated(player ?? undefined);
    if (!this._fullscreen || !player?.isConnected) return;
    if (typeof player.focusInitial === "function") {
      player.focusInitial();
      if (this.focusIn(".full")) return;
    }
    const overlay = this.renderRoot.querySelector<HTMLElement>(".full");
    const first = overlay ? tabStops(overlay)[0] : undefined;
    (first ?? overlay)?.focus();
  }

  /** True when the focus is in this layout (deep). */
  private focusInside(): boolean {
    return containsDeep(this, deepActiveElement() ?? null);
  }

  /** True when the focus is inside the part `selector` of the layout. */
  private focusIn(selector: string): boolean {
    const part = this.renderRoot.querySelector(selector);
    return Boolean(part) && containsDeep(part!, deepActiveElement() ?? null);
  }

  /* ---------------------------------------------------------------- */
  /* Rendering                                                         */
  /* ---------------------------------------------------------------- */

  protected override willUpdate(changed: PropertyValues<this>): void {
    // The "More" sheet exists only on the phone and only with entries behind it.
    if (this._moreOpen && (changed.has("mode") || changed.has("navItems"))) {
      if (this.mode !== "phone" || splitPhoneNav(this.navItems).more.length === 0) {
        this._moreOpen = false;
        this.moreOpener = undefined;
      }
    }
  }

  private viewProps(id: TabId): PanelProps {
    return {
      hass: this.hass,
      config: this.config,
      playerId: this.playerId,
      api: this.api,
      ctx: this.ctx,
      params: this.tabParams?.[id],
    };
  }

  private get phone(): boolean {
    return this.mode === "phone";
  }

  /** The home link, or nothing without `home_path`. */
  private renderHome() {
    const config = this.config;
    if (!config?.home_path) return nothing;
    const { home_title: title, home_path: path, home_icon: icon } = config;
    // One line with an ellipsis where the column is narrow: the full text is the name and the tooltip.
    return html`<a class="home" href=${path} title=${title} aria-label=${title} @click=${(ev: MouseEvent) => this.onHomeClick(ev, path)}>
      <ha-icon icon=${icon} aria-hidden="true"></ha-icon><span class="home-title">${title}</span>
    </a>`;
  }

  /** Navigation entries as a list; on the phone the rest behind "More". */
  private renderNavList(phone: boolean) {
    const hass = this.hass;
    const { bar, more } = phone ? splitPhoneNav(this.navItems) : { bar: [...this.navItems], more: [] as PanelNavId[] };
    const inMore = this.nav !== undefined && more.includes(this.nav);
    return html`<ul class="nav-list" role="list">
      ${bar.map(
        (id) => html`<li>
          <button
            class="nav-item"
            id="nav-${id}"
            type="button"
            aria-current=${id === this.nav ? "page" : nothing}
            aria-controls="content"
            aria-label=${!phone && this._navFolded ? t(hass, `nav.${id}`) : nothing}
            title=${!phone ? t(hass, `nav.${id}`) : nothing}
            @click=${() => this.ctx?.openTab(id)}
          >
            <span class="ind">
              <ha-icon icon=${NAV_ICONS[id]} aria-hidden="true"></ha-icon>
              <span class="label">${t(hass, `nav.${id}`)}</span>
            </span>
          </button>
        </li>`,
      )}
      ${more.length > 0
        ? html`<li>
            <button
              class="nav-item more-btn"
              id="nav-more"
              type="button"
              aria-haspopup="dialog"
              aria-expanded=${this._moreOpen ? "true" : "false"}
              aria-label=${inMore ? t(hass, "nav.more_current", { name: t(hass, `nav.${this.nav!}`) }) : nothing}
              ?current=${inMore}
              @click=${(ev: Event) => this.openMore(ev.currentTarget as HTMLElement)}
            >
              <span class="ind">
                <ha-icon icon=${MORE_ICON}></ha-icon>
                <span class="label">${t(hass, "nav.more")}</span>
              </span>
            </button>
          </li>`
        : nothing}
    </ul>`;
  }

  /** The "More" sheet of the phone: the navigation entries that do not fit into the bar. */
  private renderMore() {
    if (!this._moreOpen) return nothing;
    const hass = this.hass;
    const { more } = splitPhoneNav(this.navItems);
    return html`<div class="more-scrim" @click=${() => this.closeMore()}></div>
      <div class="more menu-surface" role="dialog" aria-modal="true" aria-labelledby="more-title" @keydown=${this.onMoreKeyDown}>
        <div class="panel-head">
          <h2 class="panel-title" id="more-title">${t(hass, "more.title")}</h2>
          <button class="icon-btn secondary close" type="button" aria-label=${t(hass, "more.close")} @click=${() => this.closeMore()}>
            <ha-icon icon=${ICONS.close}></ha-icon>
          </button>
        </div>
        <ul class="more-list" role="list">
          ${more.map(
            (id) => html`<li>
              <button
                class="menu-option more-item"
                id="more-${id}"
                type="button"
                aria-current=${id === this.nav ? "page" : nothing}
                aria-controls="content"
                @click=${() => this.chooseMore(id)}
              >
                <ha-icon icon=${NAV_ICONS[id]}></ha-icon><span>${t(hass, `nav.${id}`)}</span>
              </button>
            </li>`,
          )}
        </ul>
      </div>`;
  }

  private renderColumnToggle(column: "nav" | "queue") {
    const nav = column === "nav";
    const folded = nav ? this._navFolded : this._queueFolded;
    const label = t(this.hass, nav ? "nav.label" : "queue.title");
    return html`<button class="column-toggle icon-btn secondary" type="button"
      aria-label=${label} title=${label} aria-expanded=${String(!folded)}
      aria-controls=${nav ? "shell-navigation" : "shell-queue"}
      @click=${() => {
        if (nav) this._navFolded = !this._navFolded;
        else this._queueFolded = !this._queueFolded;
      }}>
      <ha-icon aria-hidden="true" icon=${nav ? ICONS.menu : ICONS.queue}></ha-icon>
    </button>`;
  }

  /**
   * The queue column. One element for the life of the layout; while the full-card player covers
   * it (that one has its own queue) it is detached, so the two do not both ask for pages.
   */
  private renderQueue(blocked: boolean) {
    let queue: typeof this.queueElement;
    if (!this._fullscreen) {
      if (!this.queueElement) {
        this.queueElement = document.createElement("massha-queue");
        this.queueElement.id = "shell-queue";
        this.queueElement.showNowPlaying = false;
      }
      queue = this.queueElement;
      queue.hidden = this._queueFolded;
      applyPanelProps(queue, this.viewProps("now_playing"));
    }
    return html`<aside class="queue" id="queue" aria-label=${t(this.hass, "queue.title")} ?inert=${blocked}>
      ${queue ? this.renderColumnToggle("queue") : nothing} ${queue ?? nothing}
    </aside>`;
  }

  private renderFullscreen() {
    if (!this._fullscreen) return nothing;
    const player = this.pool?.get("now_playing", this.viewProps("now_playing"));
    if (!player) return nothing;
    const wide = !this.phone;
    if (player.wide !== wide) player.wide = wide;
    // aria-expanded of its speaker button.
    if (player.speakersOpen !== this._speakersOpen) player.speakersOpen = this._speakersOpen;
    return html`<div class="full" tabindex="-1" ?inert=${this._speakersOpen} @keydown=${this.onFullKeyDown}>${player}</div>`;
  }

  private readonly onFullKeyDown = (ev: KeyboardEvent): void => {
    trapTab(ev, this.renderRoot.querySelector(".full"));
  };

  private readonly onSheetKeyDown = (ev: KeyboardEvent): void => {
    trapTab(ev, this.renderRoot.querySelector(".speakers"));
  };

  private readonly onMoreKeyDown = (ev: KeyboardEvent): void => {
    trapTab(ev, this.renderRoot.querySelector(".more"));
  };

  private renderSpeakers() {
    if (!this._speakersOpen) return nothing;
    const hass = this.hass;
    const view = this.pool?.get("speakers", this.viewProps("speakers"));
    return html`<div class="speakers-scrim" @click=${() => this.closeSpeakers()}></div>
      <div
        class="speakers menu-surface"
        role="dialog"
        aria-modal="true"
        aria-labelledby="speakers-title"
        @keydown=${this.onSheetKeyDown}
      >
        <div class="panel-head">
          <h2 class="panel-title" id="speakers-title">${t(hass, "speakers.title")}</h2>
          <button class="icon-btn secondary close" type="button" aria-label=${t(hass, "speakers.close")} @click=${() => this.closeSpeakers()}>
            <ha-icon icon=${ICONS.close}></ha-icon>
          </button>
        </div>
        <div class="sheet-body">${view ?? nothing}</div>
      </div>`;
  }

  protected override render() {
    const hass = this.hass;
    const nav = this.nav;
    const view = nav ? this.pool?.get(nav, this.viewProps(nav)) : undefined;
    const phone = this.phone;
    // Behind the full-card player and the speaker panel everything is inert.
    const blocked = this._speakersOpen || this._fullscreen || this._moreOpen;
    const home = this.renderHome();
    const navLabel = t(hass, "nav.label");
    const content = html`<section class="content" id="content" tabindex="-1" aria-label=${nav ? t(hass, `nav.${nav}`) : nothing} ?inert=${blocked}>
      ${view ?? nothing}
    </section>`;
    const bar = html`<massha-player-bar
      class="bar"
      .hass=${this.hass}
      .config=${this.config}
      .playerId=${this.playerId}
      .api=${this.api}
      .ctx=${this.ctx}
      .variant=${phone ? "mini" : "bar"}
      .speakersOpen=${this._speakersOpen}
      ?inert=${blocked}
    ></massha-player-bar>`;
    // One template for every mode: content area and player bar stay the same nodes when the
    // mode changes, so the view is not re-attached (no focus jump, no lost scroll position).
    // DOM order = visual order: phone home link, content, mini player, navigation; wide/tablet
    // side column (navigation, home link), content, queue, player bar.
    const start = phone
      ? home === nothing
        ? nothing
        : html`<div class="top" ?inert=${blocked}>${home}</div>`
      : html`<div class="side" ?inert=${blocked}>
          <div class="nav-head">
            ${this.renderColumnToggle("nav")} <span class="brand">Music Assistant</span>
          </div>
          <nav class="nav" id="shell-navigation" aria-label=${navLabel}>${this.renderNavList(false)}</nav>
          ${home === nothing ? nothing : html`<div class="home-row">${home}</div>`}
        </div>`;
    return html`<div class="shell" ?nav-folded=${!phone && this._navFolded} ?queue-folded=${!phone && this._queueFolded}>
      ${start} ${content} ${phone ? nothing : this.renderQueue(blocked)} ${bar}
      ${phone ? html`<nav class="navbar" aria-label=${navLabel} ?inert=${blocked}>${this.renderNavList(true)}</nav>` : nothing}
      ${this.renderFullscreen()} ${phone ? this.renderMore() : nothing} ${this.renderSpeakers()}
    </div>`;
  }
}

if (!customElements.get(LAYOUT_TAG)) customElements.define(LAYOUT_TAG, MasshaPanelLayout);

declare global {
  interface HTMLElementTagNameMap {
    "massha-panel-layout": MasshaPanelLayout;
  }
}
