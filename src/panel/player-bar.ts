// Wide playback controls and the compact phone player. Both open the full-card player.

import { html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { styleMap } from "lit/directives/style-map.js";
import { NEEDS } from "../api/ma.ts";
import { SUBTITLE_SEPARATOR } from "../api/normalize.ts";
import "../components/cover.ts";
import { FULLSCREEN_EVENT, fire, type ToggleEventDetail } from "../components/events.ts";
import { mediaLine } from "../components/media-line.ts";
import { isIdleWithMedia, nowPlaying } from "../components/player-info.ts";
import { iconButtonStyles, menuStyles, textButtonStyles } from "../components/styles.ts";
import { supports } from "../core/features.ts";
import { playerName } from "../core/players.ts";
import { mediaDuration } from "../core/progress.ts";
import { directionOf, languageOf } from "../i18n/languages.ts";
import { t as tf } from "../i18n/now-playing-full.ts";
import { t } from "../i18n/player-bar.ts";
import type { HassEntity } from "../types.ts";
import { isMuted, playerView, showsProgress, volumeIcon, volumeOf, type PlayerView } from "./now-playing-full/logic.ts";
import { transportStyles } from "./now-playing-full/styles.ts";
import { MasshaTransport } from "./now-playing-full/transport.ts";
import { playerBarStyles } from "./player-bar/styles.ts";

const TAG = "massha-player-bar";

type PlayerBarVariant = "bar" | "mini";

/**
 * A click on one of these is theirs; any other click on the bar opens the full-card player.
 * The volume pop-over is a dialog of its own.
 */
const INTERACTIVE = "button, a, input, select, textarea, massha-slider, [role=slider], [role=dialog]";

export class MasshaPlayerBar extends MasshaTransport {
  static override properties = {
    ...MasshaTransport.properties,
    variant: { type: String, reflect: true },
    _volumeOpen: { state: true },
  };

  /** "bar" (wide layout) or "mini" (phone layout). Set by the shell. */
  declare variant: PlayerBarVariant;
  /** Volume pop-over of narrow bars is open. */
  declare _volumeOpen: boolean;

  /** Watches the bar width while the volume pop-over is open. */
  private resize: ResizeObserver | undefined;

  private readonly onDocumentPointerDown = (ev: Event): void => {
    const pop = this.renderRoot.querySelector(".vol-compact");
    if (pop && !ev.composedPath().includes(pop)) this.closeVolume(false);
  };

  constructor() {
    super();
    this.variant = "bar";
    this._volumeOpen = false;
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.setVolumeOpen(false);
  }

  private get mini(): boolean {
    return this.variant === "mini";
  }

  /* ---------------------------------------------------------------- */
  /* Update cycle                                                      */
  /* ---------------------------------------------------------------- */

  protected override willUpdate(changed: PropertyValues<this>): void {
    super.willUpdate(changed);
    if (changed.has("playerId") || (changed.has("variant") && this.mini)) this.setVolumeOpen(false);
  }

  protected override updated(changed: PropertyValues<this>): void {
    super.updated(changed);
    // The pop-over closes when its trigger is gone (e.g. the player lost VOLUME_SET).
    if (this._volumeOpen && !this.renderRoot.querySelector(".vol-toggle")) this.setVolumeOpen(false);
  }

  /* ---------------------------------------------------------------- */
  /* Actions                                                           */
  /* ---------------------------------------------------------------- */

  /** Opens the full-card player; the event leaves from the cover/title button. */
  openFullscreen(): void {
    const origin = this.renderRoot.querySelector<HTMLElement>("button.open") ?? this;
    fire<ToggleEventDetail>(origin, FULLSCREEN_EVENT, { open: true });
  }

  /** A click on the bar outside its buttons and sliders opens the full-card player. */
  private onSurfaceClick(ev: MouseEvent): void {
    if (ev.defaultPrevented) return;
    for (const node of ev.composedPath()) {
      if (node === ev.currentTarget) break;
      if (node instanceof Element && node.matches(INTERACTIVE)) return;
    }
    this.openFullscreen();
  }

  private setVolumeOpen(open: boolean): void {
    if (open === this._volumeOpen) return;
    this._volumeOpen = open;
    if (open) {
      document.addEventListener("pointerdown", this.onDocumentPointerDown, true);
      // The bar grew wide again (inline slider back, the icon hidden): the pop-over closes.
      if (typeof ResizeObserver === "function") {
        this.resize = new ResizeObserver(() => {
          const toggle = this.renderRoot.querySelector<HTMLElement>(".vol-toggle");
          if (!toggle || (typeof toggle.checkVisibility === "function" && !toggle.checkVisibility())) this.closeVolume(false);
        });
        void this.updateComplete.then(() => {
          const wrap = this.renderRoot.querySelector(".wrap");
          if (wrap && this._volumeOpen) this.resize?.observe(wrap);
        });
      }
    } else {
      document.removeEventListener("pointerdown", this.onDocumentPointerDown, true);
      this.resize?.disconnect();
      this.resize = undefined;
    }
  }

  /** Opens the volume pop-over of narrow bars; the focus goes to its slider. */
  openVolume(): void {
    this.setVolumeOpen(true);
    void this.updateComplete.then(async () => {
      const slider = this.renderRoot.querySelector<HTMLElement & { updateComplete?: Promise<unknown> }>(".vol-pop massha-slider");
      await slider?.updateComplete;
      // The slider's focusable handle lives in its shadow root.
      slider?.shadowRoot?.querySelector<HTMLElement>(".slider")?.focus();
    });
  }

  closeVolume(restoreFocus = true): void {
    if (!this._volumeOpen) return;
    this.setVolumeOpen(false);
    if (restoreFocus) void this.updateComplete.then(() => this.renderRoot.querySelector<HTMLElement>(".vol-toggle")?.focus());
  }

  private onVolumeToggle(): void {
    if (this._volumeOpen) this.closeVolume(true);
    else this.openVolume();
  }

  private onVolumeKeyDown(ev: KeyboardEvent): void {
    if (ev.key !== "Escape") return;
    ev.preventDefault();
    ev.stopPropagation();
    this.closeVolume(true);
  }

  private onVolumeFocusOut(ev: FocusEvent): void {
    const next = ev.relatedTarget as Node | null;
    const wrap = this.renderRoot.querySelector(".vol-compact");
    // Leaving the pop-over with Tab closes it (focus stays where it went).
    if (next && wrap && !wrap.contains(next) && !ev.composedPath().includes(next)) this.closeVolume(false);
  }

  /* ---------------------------------------------------------------- */
  /* Rendering                                                         */
  /* ---------------------------------------------------------------- */

  /** Title, subtitle and icon of a view without media. */
  private stateText(view: PlayerView): { title: string; sub: string; icon: string } {
    const hass = this.hass;
    const name = this.playerId ? playerName(hass, this.playerId) : "";
    const rtl = directionOf(languageOf(hass)) === "rtl";
    switch (view) {
      case "none":
        return { title: t(hass, "none.title"), sub: rtl ? tf(hass, "no_player.text") : t(hass, "none.text"), icon: "mdi:speaker-off" };
      case "unavailable":
        return { title: t(hass, "unavailable.title", { name }), sub: rtl ? tf(hass, "unavailable.text") : t(hass, "unavailable.text"), icon: "mdi:speaker-off" };
      case "off":
        return { title: t(hass, "off.title", { name }), sub: "", icon: "mdi:power-off" };
      default:
        return { title: t(hass, "empty.title"), sub: t(hass, "empty.text", { name }), icon: "mdi:music-note-off" };
    }
  }

  /** Cover and title as one button that opens the full-card player (every view). */
  private renderOpen(stateObj: HassEntity | undefined, view: PlayerView) {
    const hass = this.hass;
    let title: string;
    let sub: string;
    let cover: TemplateResult;
    let ready = "";
    const hasMedia = view === "media";
    if (hasMedia) {
      const media = nowPlaying(stateObj)!;
      title = media.title;
      // "Artist · Album" (mini: just the artist), preceded by "Ready" when idle.
      sub = this.mini ? (media.artist ?? media.subtitle) : media.subtitle;
      if (isIdleWithMedia(stateObj)) ready = tf(hass, "ready");
      cover = html`<massha-cover .src=${this.coverSrc(stateObj)} .size=${120} .icon=${"mdi:music"}></massha-cover>`;
    } else {
      const state = this.stateText(view);
      title = state.title;
      sub = state.sub;
      cover = html`<massha-cover .icon=${state.icon}></massha-cover>`;
    }
    const subtitle = [ready, sub].filter(Boolean).join(SUBTITLE_SEPARATOR);
    return html`<button
      class="open"
      type="button"
      aria-label=${t(hass, "open.label", { title: [title, subtitle].filter(Boolean).join(SUBTITLE_SEPARATOR) })}
      @click=${this.openFullscreen}
    >
      ${cover}
      <span class="text">
        <span class="title ${hasMedia ? "" : "quiet"}" dir=${hasMedia ? "auto" : nothing} title=${title}>${title}</span>
        ${subtitle ? html`<span class="sub" dir=${hasMedia && sub ? "auto" : nothing} title=${subtitle}>${mediaLine(hass, sub, ready)}</span>` : nothing}
      </span>
    </button>`;
  }

  private renderTurnOn(stateObj: HassEntity | undefined, view: PlayerView, icon: boolean) {
    if (view !== "off" || !stateObj || !supports(stateObj, NEEDS.turnOn)) return nothing;
    const label = tf(this.hass, "turn_on");
    return icon
      ? html`<button class="icon-btn power-on" type="button" aria-label=${label} @click=${() => this.api?.turnOn(this.playerId)}>
          <ha-icon icon="mdi:power"></ha-icon>
        </button>`
      : html`<button class="text-btn power-on" type="button" @click=${() => this.api?.turnOn(this.playerId)}>
          <ha-icon icon="mdi:power"></ha-icon><span>${label}</span>
        </button>`;
  }

  private renderCenter(stateObj: HassEntity | undefined, view: PlayerView) {
    if (view === "off") return html`<div class="center"><div class="controls">${this.renderTurnOn(stateObj, view, false)}</div></div>`;
    if (view !== "media") return html`<div class="center"></div>`;
    return html`<div class="center">${this.renderControls(stateObj!)} ${this.renderProgress(stateObj!)}</div>`;
  }

  private renderVolume(stateObj: HassEntity | undefined, view: PlayerView): TemplateResult | typeof nothing {
    if (!stateObj || view === "none" || view === "unavailable" || view === "off") return nothing;
    const hass = this.hass;
    const canSet = this.canSetVolume(stateObj);
    if (!canSet && !supports(stateObj, NEEDS.volumeMute)) return nothing;
    const level = volumeOf(stateObj);
    const muted = isMuted(stateObj);
    // Narrow bars: an icon that opens a small pop-over with the slider (only when there is one).
    const value = muted ? t(hass, "volume.muted") : level !== undefined ? this.formatVolume(level * 100) : "";
    const compact = canSet
      ? html`<div class="vol-compact" @keydown=${this.onVolumeKeyDown} @focusout=${this.onVolumeFocusOut}>
          <button
            class="icon-btn vol-toggle secondary"
            type="button"
            aria-haspopup="dialog"
            aria-expanded=${this._volumeOpen ? "true" : "false"}
            aria-label=${t(hass, "volume.open", { value })}
            @click=${this.onVolumeToggle}
          >
            <ha-icon icon=${volumeIcon(level, muted)}></ha-icon>
          </button>
          ${this._volumeOpen
            ? html`<div class="vol-pop menu-surface" role="dialog" aria-label=${tf(hass, "volume")}>
                ${this.renderMute(stateObj, "in-pop")} ${this.renderVolumeSlider(stateObj)}
              </div>`
            : nothing}
        </div>`
      : html`<div class="vol-compact">${this.renderMute(stateObj)}</div>`;
    return html`<div class="vol-inline">${this.renderMute(stateObj)} ${this.renderVolumeSlider(stateObj)}</div>
      ${compact}`;
  }

  private renderBar(stateObj: HassEntity | undefined, view: PlayerView) {
    const hass = this.hass;
    return html`<div class="bar" role="region" aria-label=${t(hass, "label")} @click=${this.onSurfaceClick}>
      <div class="now">${this.renderOpen(stateObj, view)} ${view === "media" ? this.renderFavorite(stateObj!) : nothing}</div>
      ${this.renderCenter(stateObj, view)}
      <div class="side">
        ${this.renderVolume(stateObj, view)} ${this.renderSpeaker(stateObj)}
      </div>
    </div>`;
  }

  /** Thin progress line on top of the mini player (display only, aria-hidden). */
  private renderLine(stateObj: HassEntity | undefined, view: PlayerView) {
    const duration = mediaDuration(stateObj);
    if (view !== "media" || !showsProgress(stateObj, duration)) return nothing;
    const share = Math.min(100, (this.position(stateObj!, duration!) / duration!) * 100);
    return html`<div class="line" aria-hidden="true"><div class="line-fill" style=${styleMap({ width: `${share}%` })}></div></div>`;
  }

  private renderMini(stateObj: HassEntity | undefined, view: PlayerView) {
    return html`<div class="mini" role="region" aria-label=${t(this.hass, "label")} @click=${this.onSurfaceClick}>
      ${this.renderLine(stateObj, view)} ${this.renderOpen(stateObj, view)}
      ${view === "media" ? this.renderControls(stateObj!, { mini: true }) : this.renderTurnOn(stateObj, view, true)}
      ${this.renderSpeaker(stateObj, { name: false, chevron: false })}
    </div>`;
  }

  protected override render() {
    const stateObj = this.stateObj();
    const view = playerView(this.playerId, stateObj);
    return html`<div class="wrap">${this.mini ? this.renderMini(stateObj, view) : this.renderBar(stateObj, view)}</div>`;
  }

  static override styles = [iconButtonStyles, textButtonStyles, menuStyles, transportStyles, playerBarStyles];
}

if (!customElements.get(TAG)) customElements.define(TAG, MasshaPlayerBar);

declare global {
  interface HTMLElementTagNameMap {
    "massha-player-bar": MasshaPlayerBar;
  }
}
