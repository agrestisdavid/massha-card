// Media list row with playback, browsing and a pointer- or keyboard-accessible action menu.

import { LitElement, css, html, nothing } from "lit";
import { OPENABLE_TYPES, type MediaItem } from "../api/types.ts";
import { itemName, t } from "../i18n/common.ts";
import type { HomeAssistant } from "../types.ts";
import "./cover.ts";
import { MENU_EVENT, OPEN_EVENT, PLAY_EVENT, fire, type ItemEventDetail, type PlayEventDetail } from "./events.ts";
import { ICONS, typeIcon } from "./icons.ts";
import { focusRingInsetRule, iconButtonStyles } from "./styles.ts";

type TapAction = "auto" | "play" | "open" | "menu";

export const LONG_PRESS_MS = 500;
/** A pointer that moves farther than this (px) cancels a long press (scrolling). */
export const MOVE_TOLERANCE_PX = 10;
/** Long press and the browser's contextmenu gesture may both open the menu: one wins. */
export const MENU_DEDUPE_MS = 700;
/** After the release of a long press, its click is swallowed for this long. */
export const CLICK_GUARD_MS = 400;
/** Upper bound of the click guard while the finger stays down. */
const CLICK_GUARD_MAX_MS = 15000;

/**
 * Swallows the next click on the page once: after a long press opened the play menu, the
 * release still produces a click where the finger is, and that spot now shows the sheet.
 * The guard ends CLICK_GUARD_MS after the pointer goes up (at once counted when no pointer is
 * down, e.g. a right click), or after one swallowed click.
 */
export function guardNextClick(doc: Document = document, pressed = true, onEnd?: () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stop = (): void => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    doc.removeEventListener("click", swallow, true);
    doc.removeEventListener("pointerup", released, true);
    doc.removeEventListener("pointercancel", released, true);
    onEnd?.();
  };
  const swallow = (ev: Event): void => {
    ev.preventDefault();
    ev.stopPropagation();
    ev.stopImmediatePropagation();
    stop();
  };
  const released = (): void => {
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(stop, CLICK_GUARD_MS);
  };
  doc.addEventListener("click", swallow, true);
  doc.addEventListener("pointerup", released, true);
  doc.addEventListener("pointercancel", released, true);
  timer = setTimeout(stop, pressed ? CLICK_GUARD_MAX_MS : CLICK_GUARD_MS);
  return stop;
}

/** What a tap does for this item. `auto`: album/playlist/artist open, everything else plays. */
export function resolveTapAction(action: TapAction | undefined, item: Pick<MediaItem, "mediaType">): "play" | "open" | "menu" {
  if (action === "play" || action === "open" || action === "menu") {
    if (action === "open" && !OPENABLE_TYPES.includes(item.mediaType)) return "play";
    return action;
  }
  return OPENABLE_TYPES.includes(item.mediaType) ? "open" : "play";
}

export class MasshaMediaRow extends LitElement {
  static override shadowRootOptions: ShadowRootInit = { ...LitElement.shadowRootOptions, delegatesFocus: true };

  static override properties = {
    item: { attribute: false },
    hass: { attribute: false },
    tapAction: { attribute: "tap-action" },
    noPlay: { type: Boolean, attribute: "no-play" },
    noMenu: { type: Boolean, attribute: "no-menu" },
    active: { type: Boolean, reflect: true },
    disabled: { type: Boolean, reflect: true },
  };

  declare item: MediaItem | undefined;
  declare hass: HomeAssistant | undefined;
  declare tapAction: TapAction;
  /** Hide the play button. */
  declare noPlay: boolean;
  /** Hide the "more" button (long press / right click still work). */
  declare noMenu: boolean;
  /** Highlight (e.g. the playing item). */
  declare active: boolean;
  declare disabled: boolean;

  private pressTimer: ReturnType<typeof setTimeout> | undefined;
  private pressStart: { x: number; y: number } | undefined;
  private lastMenuAt = 0;
  private stopGuard: (() => void) | undefined;

  constructor() {
    super();
    this.tapAction = "auto";
    this.noPlay = false;
    this.noMenu = false;
    this.active = false;
    this.disabled = false;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    if (!this.hasAttribute("role")) this.setAttribute("role", "listitem");
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.cancelPress();
  }

  /** The tap on the row plays (then the play button is left out of the tab order). */
  get tapPlays(): boolean {
    return this.item !== undefined && resolveTapAction(this.tapAction, this.item) === "play";
  }

  /** Focuses the main button (title area) of the row. */
  override focus(options?: FocusOptions): void {
    const main = this.renderRoot?.querySelector<HTMLElement>(".main");
    if (main) main.focus(options);
    else super.focus(options);
  }

  /** Fires the event for a tap on the row body. */
  tap(): void {
    const item = this.item;
    if (!item || this.disabled) return;
    const action = resolveTapAction(this.tapAction, item);
    if (action === "menu") this.openMenu(this.mainButton());
    else if (action === "open") fire<ItemEventDetail>(this, OPEN_EVENT, { item });
    else this.play();
  }

  play(): void {
    if (!this.item || this.disabled) return;
    fire<PlayEventDetail>(this, PLAY_EVENT, { item: this.item, options: { enqueue: "play" } });
  }

  /**
   * Opens the play menu. `origin` is the control the focus returns to afterwards (default: the
   * main button). Only pointer gestures are deduplicated (long press + contextmenu); a keyboard
   * user may reopen the menu at once.
   */
  openMenu(origin?: HTMLElement, pointer = false): void {
    if (!this.item || this.disabled) return;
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
    if (ev.button !== 0 || this.disabled) return;
    this.cancelPress();
    this.pressStart = { x: ev.clientX, y: ev.clientY };
    this.pressTimer = setTimeout(() => {
      this.pressTimer = undefined;
      this.pressStart = undefined;
      // The release clicks where the finger is, which may now be the sheet.
      this.guardClick(true);
      this.openMenu(this.mainButton(), true);
    }, LONG_PRESS_MS);
  }

  private onPointerMove(ev: PointerEvent): void {
    if (!this.pressStart) return;
    const dx = ev.clientX - this.pressStart.x;
    const dy = ev.clientY - this.pressStart.y;
    if (Math.hypot(dx, dy) > MOVE_TOLERANCE_PX) this.cancelPress();
  }

  private onClick(): void {
    this.tap();
  }

  private onContextMenu(ev: MouseEvent): void {
    ev.preventDefault();
    const pressed = this.pressStart !== undefined;
    this.cancelPress();
    this.guardClick(pressed);
    this.openMenu(this.mainButton(), true);
  }

  /** Starts the click guard unless one is running (the long press may come before contextmenu). */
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
    const subtitle = item.subtitle || t(this.hass, `type.${item.mediaType}`);
    // Albums, playlists, … name their type, so a track and an album of the same name differ.
    const name = itemName(this.hass, item);
    return html`
      <div class="row">
        <button
          class="main"
          type="button"
          ?disabled=${this.disabled}
          @click=${this.onClick}
          @pointerdown=${this.onPointerDown}
          @pointermove=${this.onPointerMove}
          @pointerup=${this.cancelPress}
          @pointercancel=${this.cancelPress}
          @pointerleave=${this.cancelPress}
          @contextmenu=${this.onContextMenu}
          @keydown=${this.onKeyDown}
        >
          <massha-cover .src=${item.image} .icon=${typeIcon(item.mediaType)} ?round=${item.mediaType === "artist"}></massha-cover>
          <span class="text">
            <span class="name" dir="auto">${item.name}</span>
            <span class="sub">
              ${item.explicit
                ? html`<span class="badge" role="img" aria-label=${t(this.hass, "label.explicit")}>E</span>`
                : nothing}
              <span class="sub-text" dir=${item.subtitle ? "auto" : nothing}>${subtitle}</span>
            </span>
          </span>
        </button>
        ${this.noMenu
          ? nothing
          : html`<button
              class="icon-btn secondary more"
              type="button"
              aria-haspopup="menu"
              aria-expanded="false"
              aria-label=${t(this.hass, "action.more", { name })}
              ?disabled=${this.disabled}
              @click=${(ev: Event) => this.openMenu(ev.currentTarget as HTMLElement)}
            >
              <ha-icon icon=${ICONS.more}></ha-icon>
            </button>`}
        ${this.noPlay
          ? nothing
          : html`<button
              class="icon-btn play"
              type="button"
              aria-label=${t(this.hass, "action.play_item", { name })}
              tabindex=${this.tapPlays ? "-1" : nothing}
              ?disabled=${this.disabled}
              @click=${() => this.play()}
            >
              <ha-icon icon=${ICONS.play}></ha-icon>
            </button>`}
      </div>
    `;
  }

  static override styles = [
    iconButtonStyles,
    css`
      :host {
        display: block;
        --massha-cover-size: 48px;
      }
      .row {
        display: flex;
        align-items: center;
        gap: 4px;
        min-height: 60px;
        padding: 0 4px 0 0;
        border-radius: 8px;
      }
      .row:hover {
        background: color-mix(in srgb, var(--primary-text-color) 4%, transparent);
      }
      .main {
        flex: 1 1 auto;
        min-width: 0;
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 6px 4px 6px 8px;
        margin: 0;
        border: none;
        border-radius: 8px;
        background: transparent;
        color: inherit;
        font: inherit;
        text-align: start;
        cursor: pointer;
        user-select: none;
        -webkit-user-select: none;
        -webkit-touch-callout: none;
        -webkit-tap-highlight-color: transparent;
      }
      .main:active {
        background: color-mix(in srgb, var(--primary-text-color) 10%, transparent);
      }
      .main:focus-visible {
        ${focusRingInsetRule}
      }
      /* Focus never hides under a sticky area of the list (e.g. the search field). */
      .main,
      .icon-btn {
        scroll-margin-top: var(--massha-scroll-margin-top, 0px);
      }
      .main[disabled] {
        cursor: default;
        color: var(--disabled-text-color);
      }
      .text {
        display: flex;
        flex-direction: column;
        min-width: 0;
        gap: 2px;
      }
      .name,
      .sub-text {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .name {
        color: var(--primary-text-color);
        font-size: 1rem;
        line-height: 1.3;
      }
      /* Active row: weight only; text never takes --primary-color. */
      :host([active]) .name {
        font-weight: 500;
      }
      :host([disabled]) .name {
        color: var(--disabled-text-color);
      }
      .sub {
        display: flex;
        align-items: center;
        gap: 6px;
        min-width: 0;
        color: var(--secondary-text-color);
        font-size: 0.875rem;
        line-height: 1.3;
      }
      .badge {
        flex: none;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        min-width: 1.1em;
        height: 1.1em;
        padding: 0 2px;
        border: 1px solid currentColor;
        border-radius: 3px;
        font-size: 0.625rem;
        font-weight: 600;
        line-height: 1;
      }
    `,
  ];
}

if (!customElements.get("massha-media-row")) customElements.define("massha-media-row", MasshaMediaRow);

declare global {
  interface HTMLElementTagNameMap {
    "massha-media-row": MasshaMediaRow;
  }
}
