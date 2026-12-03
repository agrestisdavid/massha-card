// Artwork tile with the same playback and menu gestures as a media row.

import { LitElement, css, html, nothing } from "lit";
import type { MediaItem } from "../api/types.ts";
import "./cover.ts";
import { MENU_EVENT, OPEN_EVENT, PLAY_EVENT, fire, type ItemEventDetail, type PlayEventDetail } from "./events.ts";
import { ICONS, typeIcon } from "./icons.ts";
import { LONG_PRESS_MS, MENU_DEDUPE_MS, MOVE_TOLERANCE_PX, guardNextClick, resolveTapAction } from "./media-row.ts";
import { focusRingInsetRule, iconButtonStyles } from "./styles.ts";
import { itemName, t } from "../i18n/common.ts";
import type { HomeAssistant } from "../types.ts";

const TILE_TAG = "massha-media-tile";

/** Types without a subtitle (normalize.ts): their tiles have one line. */
const NO_SUBTITLE: readonly MediaItem["mediaType"][] = ["artist", "radio"];

export class MasshaMediaTile extends LitElement {
  static override shadowRootOptions: ShadowRootInit = { ...LitElement.shadowRootOptions, delegatesFocus: true };

  static override properties = {
    item: { attribute: false },
    hass: { attribute: false },
    focusable: { type: Boolean },
  };

  declare item: MediaItem | undefined;
  /** Only the language is read. */
  declare hass: HomeAssistant | undefined;
  /** This tile is the tab stop of its row. */
  declare focusable: boolean;

  private pressTimer: ReturnType<typeof setTimeout> | undefined;
  private pressStart: { x: number; y: number } | undefined;
  private lastMenuAt = 0;
  private stopGuard: (() => void) | undefined;

  constructor() {
    super();
    this.focusable = false;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    if (!this.hasAttribute("role")) this.setAttribute("role", "listitem");
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.cancelPress();
  }

  /** Focuses the tile button. */
  override focus(options?: FocusOptions): void {
    const main = this.renderRoot?.querySelector<HTMLElement>(".main");
    if (main) main.focus(options);
    else super.focus(options);
  }

  /** Plays or opens, like a tap. */
  tap(): void {
    const item = this.item;
    if (!item) return;
    if (resolveTapAction("auto", item) === "open") fire<ItemEventDetail>(this, OPEN_EVENT, { item });
    else fire<PlayEventDetail>(this, PLAY_EVENT, { item, options: { enqueue: "play" } });
  }

  /** Opens the play menu from `origin` (default: the tile button). */
  openMenu(origin?: HTMLElement, pointer = false): void {
    if (!this.item) return;
    const now = Date.now();
    if (pointer && now - this.lastMenuAt < MENU_DEDUPE_MS) return;
    if (pointer) this.lastMenuAt = now;
    fire<ItemEventDetail>(origin ?? this.mainButton() ?? this, MENU_EVENT, { item: this.item });
  }

  private mainButton(): HTMLElement | undefined {
    return this.renderRoot?.querySelector<HTMLElement>(".main") ?? undefined;
  }

  private cancelPress(): void {
    if (this.pressTimer !== undefined) clearTimeout(this.pressTimer);
    this.pressTimer = undefined;
    this.pressStart = undefined;
  }

  private onPointerDown(ev: PointerEvent): void {
    if (ev.button !== 0) return;
    this.cancelPress();
    this.pressStart = { x: ev.clientX, y: ev.clientY };
    this.pressTimer = setTimeout(() => {
      this.pressTimer = undefined;
      this.pressStart = undefined;
      this.guardClick(true);
      this.openMenu(this.mainButton(), true);
    }, LONG_PRESS_MS);
  }

  private onPointerMove(ev: PointerEvent): void {
    if (!this.pressStart) return;
    if (Math.hypot(ev.clientX - this.pressStart.x, ev.clientY - this.pressStart.y) > MOVE_TOLERANCE_PX) this.cancelPress();
  }

  private onContextMenu(ev: MouseEvent): void {
    ev.preventDefault();
    const pressed = this.pressStart !== undefined;
    this.cancelPress();
    this.guardClick(pressed);
    this.openMenu(this.mainButton(), true);
  }

  private guardClick(pressed: boolean): void {
    if (this.stopGuard) return;
    this.stopGuard = guardNextClick(this.ownerDocument, pressed, () => {
      this.stopGuard = undefined;
    });
  }

  private onKeyDown(ev: KeyboardEvent): void {
    if (ev.key === "ContextMenu" || (ev.shiftKey && ev.key === "F10")) {
      ev.preventDefault();
      this.openMenu(this.mainButton());
    }
  }

  protected override render() {
    const item = this.item;
    if (!item) return nothing;
    const hass = this.hass;
    // The group heading names the type; artists and radio stations have no second line, other
    // tiles keep an empty one, so the tiles of a row stay equally high.
    const subtitle = item.subtitle || (NO_SUBTITLE.includes(item.mediaType) ? "" : "\u00a0");
    const name = itemName(hass, item);
    const tabindex = this.focusable ? "0" : "-1";
    return html`<div class="tile">
      <button
        class="main"
        type="button"
        tabindex=${tabindex}
        @click=${() => this.tap()}
        @pointerdown=${this.onPointerDown}
        @pointermove=${this.onPointerMove}
        @pointerup=${this.cancelPress}
        @pointercancel=${this.cancelPress}
        @pointerleave=${this.cancelPress}
        @contextmenu=${this.onContextMenu}
        @keydown=${this.onKeyDown}
      >
        <massha-cover .src=${item.image} .size=${300} .icon=${typeIcon(item.mediaType)} ?round=${item.mediaType === "artist"}></massha-cover>
        <span class="text">
          <span class="name" dir="auto">${item.name}</span>
          ${subtitle ? html`<span class="sub" dir=${item.subtitle ? "auto" : nothing}>${subtitle}</span>` : nothing}
        </span>
      </button>
      <button
        class="icon-btn secondary more"
        type="button"
        tabindex=${tabindex}
        aria-haspopup="menu"
        aria-expanded="false"
        aria-label=${t(hass, "action.more", { name })}
        @click=${(ev: Event) => this.openMenu(ev.currentTarget as HTMLElement)}
      >
        <ha-icon icon=${ICONS.more}></ha-icon>
      </button>
    </div>`;
  }

  static override styles = [
    iconButtonStyles,
    css`
      :host {
        display: block;
        flex: none;
        width: var(--massha-tile-size, 140px);
      }
      .tile {
        position: relative;
      }
      .main {
        display: flex;
        flex-direction: column;
        align-items: stretch;
        gap: 8px;
        width: 100%;
        box-sizing: border-box;
        margin: 0;
        padding: 6px 6px 8px;
        border: none;
        border-radius: 12px;
        background: transparent;
        color: inherit;
        font: inherit;
        text-align: start;
        cursor: pointer;
        user-select: none;
        -webkit-user-select: none;
        -webkit-touch-callout: none;
        -webkit-tap-highlight-color: transparent;
        --massha-cover-size: calc(var(--massha-tile-size, 140px) - 12px);
        --massha-cover-radius: 8px;
      }
      .main:hover {
        background: color-mix(in srgb, var(--primary-text-color) 4%, transparent);
      }
      .main:active {
        background: color-mix(in srgb, var(--primary-text-color) 10%, transparent);
      }
      /* Inside the tile: the row scrolls sideways and would cut a ring outside. */
      .main:focus-visible {
        ${focusRingInsetRule}
      }
      .text {
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
        /* Room for the ⋮ beside the two lines. */
        padding-inline-end: 34px;
      }
      .name,
      .sub {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .name {
        color: var(--primary-text-color);
        font-size: 0.875rem;
        font-weight: 500;
        line-height: 1.3;
      }
      .sub {
        color: var(--secondary-text-color);
        font-size: 0.8125rem;
        line-height: 1.3;
      }
      .more {
        position: absolute;
        inset-inline-end: 0;
        bottom: 2px;
        --mdc-icon-size: 20px;
      }
    `,
  ];
}

if (!customElements.get(TILE_TAG)) customElements.define(TILE_TAG, MasshaMediaTile);

declare global {
  interface HTMLElementTagNameMap {
    "massha-media-tile": MasshaMediaTile;
  }
}
