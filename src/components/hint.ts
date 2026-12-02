// Transient notifications with persistent, separate status and alert live regions.

import { LitElement, css, html, nothing } from "lit";
import { SURFACE, visuallyHidden } from "./styles.ts";
import type { NotifyLevel } from "../types.ts";
import { ICONS } from "./icons.ts";

export const HINT_DURATION_MS = 3500;
/** Errors stay longer. */
export const HINT_ERROR_DURATION_MS = 7000;

export class MasshaHint extends LitElement {
  static override properties = {
    text: { state: true },
    level: { reflect: true },
    visible: { type: Boolean, reflect: true },
    _polite: { state: true },
    _alert: { state: true },
  };

  declare text: string;
  declare level: NotifyLevel;
  declare visible: boolean;
  /** Text of the polite region (info, warning). */
  declare _polite: string;
  /** Text of the assertive region (errors). */
  declare _alert: string;

  private timer: ReturnType<typeof setTimeout> | undefined;
  private duration = HINT_DURATION_MS;
  private hovered = false;
  /** Bumped per show(); a late announcement of an older hint is dropped. */
  private seq = 0;

  constructor() {
    super();
    this.text = "";
    this.level = "info";
    this.visible = false;
    this._polite = "";
    this._alert = "";
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.clearTimer();
    this.visible = false;
  }

  show(text: string, level: NotifyLevel = "info", durationMs?: number): void {
    this.text = text;
    this.level = level;
    this.visible = true;
    this.duration = durationMs ?? (level === "error" ? HINT_ERROR_DURATION_MS : HINT_DURATION_MS);
    this.announce(text, level);
    if (!this.hovered) this.startTimer();
  }

  hide(): void {
    this.clearTimer();
    this.visible = false;
    // No stale text for the virtual cursor once the bubble is gone (emptying announces nothing).
    this.seq += 1;
    this._polite = "";
    this._alert = "";
  }

  /**
   * Puts the text into the matching region. The region is emptied first, so the same text
   * twice in a row is announced again.
   */
  private announce(text: string, level: NotifyLevel): void {
    const seq = ++this.seq;
    this._polite = "";
    this._alert = "";
    void this.updateComplete.then(() => {
      if (seq !== this.seq) return;
      if (level === "error") this._alert = text;
      else this._polite = text;
    });
  }

  private startTimer(): void {
    this.clearTimer();
    this.timer = setTimeout(() => this.hide(), this.duration);
  }

  private clearTimer(): void {
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
  }

  private onEnter(): void {
    this.hovered = true;
    this.clearTimer();
  }

  private onLeave(): void {
    this.hovered = false;
    if (this.visible) this.startTimer();
  }

  protected override render() {
    const icon = this.level === "error" ? ICONS.error : this.level === "warning" ? ICONS.warning : ICONS.info;
    return html`<div class="visually-hidden" role="status" aria-live="polite">${this._polite}</div>
      <div class="visually-hidden" role="alert" aria-live="assertive">${this._alert}</div>
      <div class="hint" aria-hidden="true" @click=${() => this.hide()} @pointerenter=${this.onEnter} @pointerleave=${this.onLeave}>
        ${this.visible ? html`<ha-icon icon=${icon}></ha-icon><span>${this.text}</span>` : nothing}
      </div>`;
  }

  static override styles = [
    visuallyHidden,
    css`
      :host {
        position: absolute;
        left: 12px;
        right: 12px;
        bottom: 12px;
        z-index: 6;
        display: flex;
        justify-content: center;
        pointer-events: none;
      }
      .hint {
        display: none;
        align-items: center;
        gap: 10px;
        max-width: 100%;
        box-sizing: border-box;
        padding: 10px 14px;
        border-radius: 10px;
        border: 1px solid var(--divider-color);
        background: ${SURFACE};
        color: var(--primary-text-color);
        font-size: 0.875rem;
        line-height: 1.35;
        pointer-events: auto;
        --mdc-icon-size: 20px;
      }
      :host([visible]) .hint {
        display: flex;
      }
      ha-icon {
        flex: none;
        color: var(--primary-color);
      }
      :host([level="warning"]) ha-icon {
        color: var(--warning-color);
      }
      :host([level="error"]) ha-icon {
        color: var(--error-color);
      }
      :host([level="warning"]) .hint {
        border-color: color-mix(in srgb, var(--warning-color) 50%, var(--divider-color));
      }
      :host([level="error"]) .hint {
        border-color: color-mix(in srgb, var(--error-color) 50%, var(--divider-color));
      }
    `,
  ];
}

if (!customElements.get("massha-hint")) customElements.define("massha-hint", MasshaHint);

declare global {
  interface HTMLElementTagNameMap {
    "massha-hint": MasshaHint;
  }
}
