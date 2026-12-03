// Modal action menu for the selected media item. The card restores focus when it closes.

import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import type { MaApi } from "../api/ma.ts";
import { OPENABLE_TYPES, type MediaItem, type PlayOptions } from "../api/types.ts";
import { t, type CommonKey } from "../i18n/common.ts";
import type { CardContext, HomeAssistant } from "../types.ts";
import "./cover.ts";
import { MENU_CLOSE_EVENT, OPEN_EVENT, fire, type ItemEventDetail, type MenuActionId } from "./events.ts";
import { ICONS, typeIcon } from "./icons.ts";
import { focusRingInsetRule, menuStyles } from "./styles.ts";

export type { MenuActionId } from "./events.ts";

interface MenuAction {
  id: MenuActionId;
  icon: string;
  label: CommonKey;
  /** play_media options; undefined for "open". */
  options?: PlayOptions;
  /** Hint shown after success (undefined: none). */
  notice?: CommonKey;
}

export const MENU_ACTIONS: readonly MenuAction[] = [
  { id: "play", icon: ICONS.play, label: "action.play", options: { enqueue: "play" } },
  { id: "next", icon: ICONS.playNext, label: "action.next", options: { enqueue: "next" }, notice: "notify.next" },
  { id: "add", icon: ICONS.add, label: "action.add", options: { enqueue: "add" }, notice: "notify.add" },
  { id: "replace", icon: ICONS.replace, label: "action.replace", options: { enqueue: "replace" }, notice: "notify.replace" },
  {
    id: "radio",
    icon: ICONS.radio,
    label: "action.radio",
    options: { enqueue: "replace", radioMode: true },
    notice: "notify.radio",
  },
  { id: "open", icon: ICONS.open, label: "action.open" },
];

/**
 * Actions offered for an item ("open" only for album, playlist, artist), optionally limited
 * to `only` (the `actions` of the massha-menu event). The order is always the menu's own.
 */
export function menuActionsFor(item: Pick<MediaItem, "mediaType">, only?: readonly MenuActionId[]): MenuAction[] {
  return MENU_ACTIONS.filter(
    (a) => (a.id !== "open" || OPENABLE_TYPES.includes(item.mediaType)) && (!only || only.includes(a.id)),
  );
}

export class MasshaPlayMenu extends LitElement {
  static override properties = {
    item: { attribute: false },
    actions: { attribute: false },
    hass: { attribute: false },
    api: { attribute: false },
    playerId: { attribute: false },
    ctx: { attribute: false },
  };

  /** Item the menu is open for; undefined = closed. */
  declare item: MediaItem | undefined;
  /** Limits the offered actions (from the massha-menu event); undefined = all. */
  declare actions: readonly MenuActionId[] | undefined;
  declare hass: HomeAssistant | undefined;
  declare api: MaApi | undefined;
  declare playerId: string | undefined;
  declare ctx: CardContext | undefined;

  close(): void {
    fire(this, MENU_CLOSE_EVENT);
  }

  /** Runs an action. Resolves true when the service was called (or "open" fired). */
  async choose(action: MenuAction): Promise<boolean> {
    const item = this.item;
    if (!item) return false;
    this.close();
    if (action.id === "open") {
      fire<ItemEventDetail>(this, OPEN_EVENT, { item });
      return true;
    }
    const ok = (await this.api?.playMedia(this.playerId, item, action.options)) ?? false;
    if (ok && action.notice) this.ctx?.notify(t(this.hass, action.notice, { name: item.name }));
    return ok;
  }

  private items(): HTMLElement[] {
    return [...(this.renderRoot.querySelectorAll<HTMLElement>("[role=menuitem]") ?? [])];
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("item")) this.toggleAttribute("open", Boolean(this.item));
  }

  protected override updated(changed: PropertyValues<this>): void {
    if (changed.has("item") && this.item && !changed.get("item")) {
      this.items()[0]?.focus();
    }
  }

  private onKeyDown(ev: KeyboardEvent): void {
    const items = this.items();
    if (items.length === 0) return;
    const current = items.indexOf(this.shadowRoot?.activeElement as HTMLElement);
    let next: number | undefined;
    switch (ev.key) {
      case "Escape":
        ev.preventDefault();
        ev.stopPropagation();
        this.close();
        return;
      case "ArrowDown":
        next = (current + 1) % items.length;
        break;
      case "ArrowUp":
        next = (current - 1 + items.length) % items.length;
        break;
      case "Home":
        next = 0;
        break;
      case "End":
        next = items.length - 1;
        break;
      case "Tab":
        next = ev.shiftKey ? (current - 1 + items.length) % items.length : (current + 1) % items.length;
        break;
      default:
        return;
    }
    ev.preventDefault();
    items[next]?.focus();
  }

  protected override render() {
    const item = this.item;
    if (!item) return nothing;
    const label = t(this.hass, "menu.label", { name: item.name });
    return html`
      <div class="scrim" @click=${() => this.close()}></div>
      <div class="sheet menu-surface" role="menu" aria-label=${label} @keydown=${this.onKeyDown}>
        <div class="head" aria-hidden="true">
          <massha-cover .src=${item.image} .icon=${typeIcon(item.mediaType)} ?round=${item.mediaType === "artist"}></massha-cover>
          <div class="text">
            <div class="name" dir="auto">${item.name}</div>
            <div class="sub" dir=${item.subtitle ? "auto" : nothing}>${item.subtitle || t(this.hass, `type.${item.mediaType}`)}</div>
          </div>
        </div>
        ${menuActionsFor(item, this.actions).map(
          (action) => html`<button class="action menu-option" role="menuitem" type="button" @click=${() => this.choose(action)}>
            <ha-icon icon=${action.icon}></ha-icon>
            <span>${t(this.hass, action.label)}</span>
          </button>`,
        )}
        <div class="sep" role="separator"></div>
        <button class="action menu-option close" role="menuitem" type="button" @click=${() => this.close()}>
          <ha-icon icon=${ICONS.close}></ha-icon>
          <span>${t(this.hass, "action.close")}</span>
        </button>
      </div>
    `;
  }

  static override styles = [
    menuStyles,
    css`
      :host {
        position: absolute;
        inset: 0;
        z-index: 5;
        display: none;
      }
      :host([open]) {
        display: block;
      }
      .scrim {
        position: absolute;
        inset: 0;
        background: color-mix(in srgb, var(--primary-background-color) 70%, transparent);
      }
      .sheet {
        position: absolute;
        left: 8px;
        right: 8px;
        bottom: 8px;
        max-width: 420px;
        margin: 0 auto;
        max-height: calc(100% - 16px);
        overflow-y: auto;
        overscroll-behavior: contain;
        padding: 8px 0;
        --massha-cover-size: 44px;
      }
      .head {
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 4px 16px 10px;
        margin-bottom: 4px;
        border-bottom: 1px solid var(--divider-color);
      }
      .text {
        min-width: 0;
      }
      .name,
      .sub {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .name {
        font-weight: 500;
      }
      .sub {
        color: var(--secondary-text-color);
        font-size: 0.875rem;
      }
      .action {
        gap: 16px;
        min-height: 48px;
        padding: 0 16px;
        --mdc-icon-size: 22px;
      }
      .action ha-icon {
        color: var(--secondary-text-color);
      }
      .action:focus-visible {
        ${focusRingInsetRule}
      }
      .sep {
        height: 1px;
        margin: 4px 0;
        background: var(--divider-color);
      }
    `,
  ];
}

if (!customElements.get("massha-play-menu")) customElements.define("massha-play-menu", MasshaPlayMenu);

declare global {
  interface HTMLElementTagNameMap {
    "massha-play-menu": MasshaPlayMenu;
  }
}
