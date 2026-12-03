// Full-card player with queue and speaker controls. On phones the queue replaces the artwork.

import { css, html, nothing, unsafeCSS, type PropertyValues } from "lit";
import { NEEDS } from "../api/ma.ts";
import { SUBTITLE_SEPARATOR } from "../api/normalize.ts";
import "../components/cover.ts";
import { FULLSCREEN_EVENT, fire, type ToggleEventDetail } from "../components/events.ts";
import { mediaLine } from "../components/media-line.ts";
import { hasMaQueue, isIdleWithMedia, nowPlaying } from "../components/player-info.ts";
import { ICONS } from "../components/icons.ts";
import {
  ACCENT_TINT,
  ACCENT_TINT_HOVER,
  CARD_BG,
  PRESSED_RING,
  iconButtonStyles,
  placeholderStyles,
  textButtonStyles,
  visuallyHidden,
} from "../components/styles.ts";
import { supports } from "../core/features.ts";
import { getPlayers, playerName } from "../core/players.ts";
import { t as tc } from "../i18n/common.ts";
import { t } from "../i18n/now-playing-full.ts";
import type { HassEntity, HomeAssistant } from "../types.ts";
import { isSwipeClose, playerView, sourceInfo, type PlayerView } from "./now-playing-full/logic.ts";
import { transportStyles } from "./now-playing-full/styles.ts";
import { MasshaTransport } from "./now-playing-full/transport.ts";
import "./queue.ts";

const TAG = "massha-now-playing-full";

/** Apple artwork size of the large cover (it can be ~700 px wide on a big screen). */
export const FULL_COVER_SIZE = 1000;
/**
 * Height (px) below which the wide player puts title and controls next to the cover instead of
 * below it (landscape phones, low cards); the cover would get too small otherwise.
 */
export const SHORT_MAX_PX = 600;
/** After a swipe closed the player, its offset is cleared once the shell has slid it away. */
export const SWIPE_RESET_MS = 600;

interface Drag {
  id: number;
  x: number;
  y: number;
  at: number;
  dx: number;
  dy: number;
}

export class MasshaNowPlayingFull extends MasshaTransport {
  static override properties = {
    ...MasshaTransport.properties,
    wide: { type: Boolean, reflect: true },
    _showQueue: { state: true },
  };

  /** Two columns (player and queue side by side); set by the layout shell. */
  declare wide: boolean;
  /** Phone: the queue is shown in place of the cover. */
  declare _showQueue: boolean;

  /** The queue element exists once it was shown (then it stays, hidden, with its state). */
  private queueMounted = false;
  private drag: Drag | undefined;
  private resetTimer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    super();
    this.wide = false;
    this._showQueue = false;
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.drag = undefined;
    this.clearOffset();
  }

  /** Focus for opening: Play, or Close when there is no Play button. */
  focusInitial(): void {
    const root = this.renderRoot;
    (root.querySelector<HTMLElement>(".play") ?? root.querySelector<HTMLElement>(".close"))?.focus();
  }

  override focus(): void {
    this.focusInitial();
  }

  /* ---------------------------------------------------------------- */
  /* Update cycle                                                      */
  /* ---------------------------------------------------------------- */

  /** The queue inside also follows hass.services (full list and jump appear later). */
  protected override hassRelevant(previous: HomeAssistant | undefined, next: HomeAssistant | undefined): boolean {
    return super.hassRelevant(previous, next) || previous?.services !== next?.services;
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    super.willUpdate(changed);
    if (this.queueShown(this.stateObj())) this.queueMounted = true;
  }

  /** True when the queue toggle is offered (phone, a medium from a MA queue). */
  private queueToggle(stateObj: HassEntity | undefined): boolean {
    return !this.wide && playerView(this.playerId, stateObj) === "media" && hasMaQueue(stateObj);
  }

  /** True when the queue is on screen: always in the wide layout, on the phone by the toggle. */
  private queueShown(stateObj: HassEntity | undefined): boolean {
    return this.wide || (this._showQueue && this.queueToggle(stateObj));
  }

  /* ---------------------------------------------------------------- */
  /* Actions                                                           */
  /* ---------------------------------------------------------------- */

  private close(): void {
    const button = this.renderRoot.querySelector<HTMLElement>(".close") ?? this;
    fire<ToggleEventDetail>(button, FULLSCREEN_EVENT, { open: false });
  }

  private toggleQueue(): void {
    this._showQueue = !this._showQueue;
  }

  private openSearch(): void {
    this.close();
    this.ctx?.openTab("search");
  }

  /* Swipe down on the cover (touch only) */

  private full(): HTMLElement | null {
    return this.renderRoot.querySelector<HTMLElement>(".full");
  }

  private setOffset(dy: number, animate = false): void {
    const full = this.full();
    if (!full) return;
    full.classList.toggle("snap", animate);
    full.style.transform = dy > 0 ? `translateY(${dy}px)` : "";
  }

  private clearOffset(): void {
    if (this.resetTimer !== undefined) clearTimeout(this.resetTimer);
    this.resetTimer = undefined;
    this.setOffset(0);
  }

  private onArtPointerDown(ev: PointerEvent): void {
    if (ev.pointerType !== "touch" || this.drag || !ev.isPrimary) return;
    this.drag = { id: ev.pointerId, x: ev.clientX, y: ev.clientY, at: ev.timeStamp, dx: 0, dy: 0 };
    (ev.currentTarget as Element).setPointerCapture?.(ev.pointerId);
  }

  private onArtPointerMove(ev: PointerEvent): void {
    const drag = this.drag;
    if (!drag || ev.pointerId !== drag.id) return;
    drag.dx = ev.clientX - drag.x;
    drag.dy = ev.clientY - drag.y;
    this.setOffset(drag.dy > 0 && drag.dy >= Math.abs(drag.dx) ? drag.dy : 0);
  }

  private onArtPointerUp(ev: PointerEvent): void {
    const drag = this.drag;
    if (!drag || ev.pointerId !== drag.id) return;
    this.drag = undefined;
    if (isSwipeClose(drag.dx, drag.dy, ev.timeStamp - drag.at)) {
      this.close();
      // The shell slides the player away from here; the offset goes once that is done.
      this.resetTimer = setTimeout(() => this.clearOffset(), SWIPE_RESET_MS);
    } else {
      this.setOffset(0, true);
    }
  }

  private onArtPointerCancel(ev: PointerEvent): void {
    if (!this.drag || ev.pointerId !== this.drag.id) return;
    this.drag = undefined;
    this.setOffset(0, true);
  }

  /* ---------------------------------------------------------------- */
  /* Rendering                                                         */
  /* ---------------------------------------------------------------- */

  private sourceText(stateObj: HassEntity | undefined, name: string): string {
    const info = sourceInfo(stateObj, this.currentQueue(), name);
    if (!info) return "";
    return info.kind === "position" ? t(this.hass, "position", { index: info.index, count: info.count }) : info.name;
  }

  private renderHead(stateObj: HassEntity | undefined, name: string) {
    const hass = this.hass;
    const source = this.sourceText(stateObj, name);
    return html`<div class="head">
      <button class="icon-btn close" type="button" aria-label=${t(hass, "close")} @click=${this.close}>
        <ha-icon icon="mdi:chevron-down"></ha-icon>
      </button>
      <div class="where">
        <span class="where-name" dir=${name ? "auto" : nothing} title=${name || nothing}>${name || t(hass, "heading")}</span>
        ${source ? html`<span class="where-source" title=${source}>${source}</span>` : nothing}
      </div>
      <span class="head-end" aria-hidden="true"></span>
    </div>`;
  }

  private renderPlaceholder(stateObj: HassEntity | undefined, view: PlayerView, name: string) {
    const hass = this.hass;
    let icon = "mdi:music-note-off";
    let title = t(hass, "idle.title");
    let text = "";
    let action: unknown = nothing;
    if (view === "none") {
      icon = "mdi:speaker-off";
      title = t(hass, "no_player.title");
      text = getPlayers(hass, this.config?.players).length === 0 ? tc(hass, "label.no_players") : t(hass, "no_player.text");
    } else if (view === "unavailable") {
      icon = "mdi:speaker-off";
      title = t(hass, "unavailable.title", { name });
      text = t(hass, "unavailable.text");
    } else if (view === "off") {
      icon = "mdi:power-off";
      title = t(hass, "off.title", { name });
      if (stateObj && supports(stateObj, NEEDS.turnOn)) {
        action = html`<button class="text-btn power-on" type="button" @click=${() => this.api?.turnOn(this.playerId)}>
          <ha-icon icon="mdi:power"></ha-icon><span>${t(hass, "turn_on")}</span>
        </button>`;
      }
    } else {
      text = t(hass, "idle.text", { name });
      if (this.config?.tabs.includes("search")) {
        action = html`<button class="text-btn to-search" type="button" @click=${this.openSearch}>
          <ha-icon icon=${ICONS.search}></ha-icon><span>${t(hass, "idle.search")}</span>
        </button>`;
      }
    }
    return html`<div class="art state">
      <div class="placeholder">
        <ha-icon icon=${icon}></ha-icon>
        <div class="title">${title}</div>
        ${text ? html`<div class="text">${text}</div>` : nothing} ${action}
      </div>
    </div>`;
  }

  private renderCover(stateObj: HassEntity, hidden: boolean) {
    return html`<div
      class="art cover"
      ?hidden=${hidden}
      @pointerdown=${this.onArtPointerDown}
      @pointermove=${this.onArtPointerMove}
      @pointerup=${this.onArtPointerUp}
      @pointercancel=${this.onArtPointerCancel}
    >
      <massha-cover .src=${this.coverSrc(stateObj)} .size=${FULL_COVER_SIZE} .icon=${"mdi:music"}></massha-cover>
    </div>`;
  }

  private renderTitles(stateObj: HassEntity) {
    const media = nowPlaying(stateObj)!;
    // Ready with the last medium: the title stays (Play resumes), the subtitle says "Ready".
    const ready = isIdleWithMedia(stateObj) ? t(this.hass, "ready") : "";
    const sub = [ready, media.subtitle].filter(Boolean).join(SUBTITLE_SEPARATOR);
    return html`<div class="titles">
      <div class="text">
        <div class="title" dir="auto" title=${media.title}>${media.title}</div>
        <div class="sub" dir=${media.subtitle ? "auto" : nothing} title=${sub || nothing}>${mediaLine(this.hass, media.subtitle, ready)}</div>
      </div>
      ${this.renderFavorite(stateObj)}
    </div>`;
  }

  private renderTools(stateObj: HassEntity | undefined, view: PlayerView, toggle: boolean, queueShown: boolean) {
    const volume = stateObj && (view === "media" || view === "empty");
    return html`<div class="tools">
      ${volume ? html`${this.renderMute(stateObj)} ${this.renderVolumeSlider(stateObj)}` : nothing} ${this.renderSpeaker(stateObj)}
      ${toggle
        ? html`<button
            class="icon-btn queue-toggle secondary"
            type="button"
            aria-pressed=${queueShown ? "true" : "false"}
            aria-controls=${this.queueMounted ? "np-queue" : nothing}
            aria-label=${t(this.hass, "queue")}
            @click=${this.toggleQueue}
          >
            <ha-icon icon="mdi:playlist-music"></ha-icon>
          </button>`
        : nothing}
    </div>`;
  }

  protected override render() {
    const hass = this.hass;
    const id = this.playerId;
    const stateObj = this.stateObj();
    const view = playerView(id, stateObj);
    const name = id ? playerName(hass, id) : "";
    const toggle = this.queueToggle(stateObj);
    const queueShown = this.queueShown(stateObj);
    const media = view === "media";
    const queueView = queueShown && !this.wide;
    return html`<div
      class="full ${queueView ? "queue-view" : ""}"
      role="dialog"
      aria-modal="true"
      aria-label=${id ? t(hass, "dialog", { name }) : t(hass, "dialog.none")}
    >
      ${this.renderHead(stateObj, name)}
      <h2 class="visually-hidden">${t(hass, "heading")}</h2>
      ${media ? this.renderCover(stateObj!, queueView) : this.renderPlaceholder(stateObj, view, name)}
      <div class="info">
        ${media ? html`${this.renderTitles(stateObj!)} ${this.renderProgress(stateObj!)} ${this.renderControls(stateObj!)}` : nothing}
        ${this.renderTools(stateObj, view, toggle, queueShown)}
      </div>
      ${this.queueMounted
        ? html`<aside class="queue" id="np-queue" aria-label=${t(hass, "queue")} ?hidden=${!queueShown}>
            <massha-queue .hass=${hass} .config=${this.config} .playerId=${id} .api=${this.api} .ctx=${this.ctx}></massha-queue>
          </aside>`
        : nothing}
    </div>`;
  }

  static override styles = [
    iconButtonStyles,
    textButtonStyles,
    placeholderStyles,
    visuallyHidden,
    transportStyles,
    css`
      /* Size container: a low player (landscape phone, a card with few rows in a sections view)
         puts the info next to the cover. The shell's overlay gives the element its size. */
      :host {
        display: block;
        height: 100%;
        overflow: hidden;
        container: np / size;
        background: ${CARD_BG};
        color: var(--primary-text-color);
        --np-pad: max(var(--massha-gutter, 16px), 16px);
        --np-queue-width: clamp(320px, 28%, 440px);
      }
      [hidden] {
        display: none !important;
      }
      /* One grid for both layouts, so cover and queue stay the same elements. Wide: the queue
         column runs the full height on the right. */
      .full {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        grid-template-rows: auto minmax(0, 1fr) auto;
        grid-template-areas:
          "head"
          "art"
          "info";
        box-sizing: border-box;
        height: 100%;
      }
      :host([wide]) .full {
        grid-template-columns: minmax(0, 1fr) var(--np-queue-width);
        grid-template-areas:
          "head queue"
          "art queue"
          "info queue";
      }
      .full.snap {
        transition: transform 200ms ease;
      }

      /* Head: close, speaker and source */
      .head {
        grid-area: head;
        display: grid;
        grid-template-columns: 40px minmax(0, 1fr) 40px;
        align-items: center;
        gap: 8px;
        min-height: 56px;
        padding: 8px var(--np-pad) 0 calc(var(--np-pad) - 4px);
        box-sizing: border-box;
      }
      .close {
        --mdc-icon-size: 28px;
      }
      .where {
        display: flex;
        flex-direction: column;
        align-items: center;
        min-width: 0;
        text-align: center;
      }
      .where-name,
      .where-source {
        max-width: 100%;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .where-name {
        color: var(--primary-text-color);
        font-size: 0.9375rem;
        font-weight: 500;
        line-height: 1.3;
      }
      .where-source {
        color: var(--secondary-text-color);
        font-size: 0.8125rem;
        line-height: 1.3;
      }
      :host([wide]) .where {
        align-items: flex-start;
        text-align: start;
      }

      .art {
        grid-area: art;
        min-height: 0;
        box-sizing: border-box;
      }
      .art.cover {
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 12px var(--np-pad) 20px;
        container-type: size;
        /* The cover area has no scrolling and no sliders: vertical drags are the swipe. */
        touch-action: none;
      }
      .art.cover massha-cover {
        --massha-cover-size: min(100cqw, 100cqh);
        --massha-cover-radius: 12px;
      }
      .art.state {
        display: flex;
        align-items: center;
        justify-content: center;
        overflow: auto;
      }
      .art.state .placeholder {
        min-height: 0;
      }
      .queue {
        grid-area: art;
        min-height: 0;
        display: flex;
        flex-direction: column;
        border-bottom: 1px solid var(--divider-color);
      }
      :host([wide]) .queue {
        grid-area: queue;
        border-bottom: none;
        border-inline-start: 1px solid var(--divider-color);
      }
      .queue massha-queue {
        flex: 1 1 auto;
        min-height: 0;
      }

      /* Info: title, seek bar, transport, volume, speaker */
      .info {
        grid-area: info;
        justify-self: center;
        display: flex;
        flex-direction: column;
        gap: 6px;
        width: 100%;
        max-width: 40rem;
        min-width: 0;
        box-sizing: border-box;
        padding: 0 var(--np-pad) 16px;
      }
      /* Phone queue view: the queue starts with the current title, the info keeps the rest. */
      .full.queue-view .info {
        padding-top: 8px;
      }
      .full.queue-view .titles {
        display: none;
      }
      :host([wide]) .info {
        padding-bottom: 24px;
      }
      .titles {
        display: flex;
        align-items: center;
        gap: 8px;
        min-width: 0;
      }
      .titles .text {
        flex: 1 1 auto;
        min-width: 0;
      }
      .title,
      .sub {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .title {
        color: var(--primary-text-color);
        font-size: 1.375rem;
        font-weight: 600;
        line-height: 1.3;
      }
      .sub {
        min-height: 1.35em;
        color: var(--secondary-text-color);
        font-size: 1rem;
        line-height: 1.35;
      }

      /* Transport: shuffle and repeat at the edges, the three in the middle. */
      .controls {
        display: grid;
        grid-template-columns: 1fr auto auto auto 1fr;
        align-items: center;
        column-gap: 16px;
        min-height: 64px;
      }
      .controls .shuffle {
        grid-column: 1;
        justify-self: start;
      }
      .controls .previous {
        grid-column: 2;
      }
      .controls .play {
        grid-column: 3;
      }
      .controls .next {
        grid-column: 4;
      }
      .controls .repeat {
        grid-column: 5;
        justify-self: end;
      }
      .controls .previous,
      .controls .next {
        width: 48px;
        height: 48px;
        --mdc-icon-size: 32px;
      }
      .icon-btn.main {
        width: 64px;
        height: 64px;
        --mdc-icon-size: 36px;
      }

      /* Tools: volume, speaker, queue toggle. Wide: one row; phone: volume above. */
      .tools {
        display: grid;
        grid-template-columns: auto minmax(0, 1fr) auto;
        grid-template-areas:
          "mute volume volume"
          "speaker speaker toggle";
        align-items: center;
        column-gap: 4px;
        row-gap: 8px;
      }
      :host([wide]) .tools {
        grid-template-areas: "mute volume speaker";
        column-gap: 8px;
      }
      .tools .mute {
        grid-area: mute;
      }
      .tools .volume-slider {
        grid-area: volume;
        min-width: 0;
      }
      .tools .speaker {
        grid-area: speaker;
        justify-self: start;
        max-width: 100%;
      }
      :host([wide]) .tools .speaker {
        max-width: 16rem;
      }
      .tools .queue-toggle {
        grid-area: toggle;
      }
      /* Queue shown: tinted like a pressed chip, with the ring as the second cue. */
      .queue-toggle[aria-pressed="true"] {
        background: ${ACCENT_TINT};
        box-shadow: ${PRESSED_RING};
      }
      .queue-toggle[aria-pressed="true"]:hover {
        background: ${ACCENT_TINT_HOVER};
      }
      .queue-toggle[aria-pressed="true"] ha-icon {
        color: var(--primary-color);
      }
      .queue-toggle[aria-pressed="true"]:focus-visible {
        box-shadow:
          ${PRESSED_RING},
          0 0 0 2px var(--primary-text-color);
      }

      /* Wide but low (below SHORT_MAX_PX): cover and info side by side, the queue stays. */
      @container np (max-height: ${unsafeCSS(SHORT_MAX_PX)}px) {
        :host([wide]) .full {
          grid-template-columns: minmax(0, 1fr) minmax(300px, 1fr) var(--np-queue-width);
          grid-template-rows: auto minmax(0, 1fr);
          grid-template-areas:
            "head head queue"
            "art info queue";
        }
        :host([wide]) .art.cover {
          padding: 8px 8px 16px var(--np-pad);
        }
        :host([wide]) .info {
          align-self: center;
          padding: 0 12px 16px;
        }
        :host([wide]) .controls {
          column-gap: 8px;
        }
      }

      @media (prefers-reduced-motion: reduce) {
        .full.snap {
          transition: none;
        }
      }
    `,
  ];
}

if (!customElements.get(TAG)) customElements.define(TAG, MasshaNowPlayingFull);

declare global {
  interface HTMLElementTagNameMap {
    "massha-now-playing-full": MasshaNowPlayingFull;
  }
}
