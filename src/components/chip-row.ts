// Scrollable filter chips with a single roving keyboard stop.

import { LitElement, css, html } from "lit";

const CHIP_ROW_TAG = "massha-chip-row";

/** Chips of a row: its slotted buttons. */
function chipButtons(row: Element): HTMLElement[] {
  return [...row.children].filter((c): c is HTMLElement => c instanceof HTMLElement && c.localName === "button");
}

export class MasshaChipRow extends LitElement {
  private resize: ResizeObserver | undefined;
  private pressed: MutationObserver | undefined;
  private scroller: HTMLElement | null = null;

  constructor() {
    super();
    this.addEventListener("keydown", (ev) => this.onKeyDown(ev));
    this.addEventListener("focusin", (ev) => {
      const chip = ev.target as HTMLElement;
      if (chipButtons(this).includes(chip)) this.syncTabStops(chip);
    });
  }

  override connectedCallback(): void {
    super.connectedCallback();
    if (this.hasUpdated) this.observe();
    // A chip pressed by a click (or from outside) becomes the tab stop.
    if (typeof MutationObserver === "function") {
      this.pressed = new MutationObserver((records) => {
        if (!records.some((r) => r.attributeName === "aria-pressed")) return;
        const active = (this.getRootNode() as Document | ShadowRoot).activeElement;
        if (!active || !this.contains(active)) this.syncTabStops();
      });
      this.pressed.observe(this, { subtree: true, attributes: true, attributeFilter: ["aria-pressed"] });
    }
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.resize?.disconnect();
    this.resize = undefined;
    this.pressed?.disconnect();
    this.pressed = undefined;
  }

  /**
   * Gives exactly one chip tabindex 0: `focused`, else the pressed chip, else the current tab
   * stop, else the first.
   */
  syncTabStops(focused?: HTMLElement): void {
    const chips = chipButtons(this);
    if (chips.length === 0) return;
    const stop =
      focused ??
      chips.find((c) => c.getAttribute("aria-pressed") === "true") ??
      chips.find((c) => c.tabIndex === 0 && c.hasAttribute("tabindex")) ??
      chips[0]!;
    for (const chip of chips) {
      const want = chip === stop ? 0 : -1;
      // Only real changes: no attribute churn (and no observer loop).
      if (chip.getAttribute("tabindex") !== String(want)) chip.tabIndex = want;
    }
  }

  private onKeyDown(ev: KeyboardEvent): void {
    if (ev.altKey || ev.ctrlKey || ev.metaKey) return;
    const chips = chipButtons(this);
    const index = chips.indexOf(ev.target as HTMLElement);
    if (index < 0) return;
    const rtl = getComputedStyle(this).direction === "rtl";
    let next: number | undefined;
    if (ev.key === "ArrowRight") next = index + (rtl ? -1 : 1);
    else if (ev.key === "ArrowLeft") next = index + (rtl ? 1 : -1);
    else if (ev.key === "Home") next = 0;
    else if (ev.key === "End") next = chips.length - 1;
    if (next === undefined) return;
    ev.preventDefault();
    const target = chips[Math.max(0, Math.min(chips.length - 1, next))]!;
    this.syncTabStops(target);
    target.focus();
  }

  protected override firstUpdated(): void {
    this.scroller = this.renderRoot.querySelector<HTMLElement>(".scroller");
    this.observe();
    this.syncTabStops();
  }

  /** Watches the row and its chips (labels change with the language). */
  private observe(): void {
    const scroller = this.scroller;
    if (!scroller) return;
    if (typeof ResizeObserver === "function") {
      this.resize?.disconnect();
      this.resize = new ResizeObserver(() => this.updateEdges());
      this.resize.observe(scroller);
      for (const chip of this.chips()) this.resize.observe(chip);
    }
    this.updateEdges();
  }

  private chips(): Element[] {
    const slot = this.renderRoot.querySelector("slot");
    return slot ? slot.assignedElements() : [];
  }

  /** Shows a fade on each side that has more chips to scroll to (attributes only). */
  updateEdges(): void {
    const s = this.scroller;
    if (!s) return;
    const max = s.scrollWidth - s.clientWidth;
    // Math.abs: scrollLeft runs negative in right-to-left layouts.
    const pos = Math.abs(s.scrollLeft);
    this.toggleAttribute("fade-start", max > 1 && pos > 1);
    this.toggleAttribute("fade-end", max > 1 && pos < max - 1);
  }

  private onSlotChange(): void {
    if (!this.isConnected) return;
    this.observe();
    this.syncTabStops();
  }

  protected override render() {
    return html`<div class="scroller" @scroll=${this.updateEdges}><slot @slotchange=${this.onSlotChange}></slot></div>
      <div class="fade start" aria-hidden="true"></div>
      <div class="fade end" aria-hidden="true"></div>`;
  }

  static override styles = css`
    :host {
      --_pad: var(--massha-chip-row-pad, 12px);
      --_surface: var(--massha-chip-row-surface, var(--ha-card-background, var(--card-background-color)));
      position: relative;
      display: block;
      min-width: 0;
    }
    .scroller {
      display: flex;
      gap: 6px;
      padding: 0 var(--_pad);
      overflow-x: auto;
      overscroll-behavior-x: contain;
      scrollbar-width: none;
      -webkit-overflow-scrolling: touch;
      /* Keyboard focus scrolls a chip clear of the fades. */
      scroll-padding-inline: 32px;
    }
    .scroller::-webkit-scrollbar {
      display: none;
    }
    ::slotted(*) {
      flex: none;
    }
    .fade {
      position: absolute;
      top: 0;
      bottom: 0;
      z-index: 1;
      width: 36px;
      pointer-events: none;
      opacity: 0;
      transition: opacity 150ms ease;
    }
    .fade.start {
      inset-inline-start: 0;
      background: linear-gradient(to right, var(--_surface) 25%, transparent);
    }
    .fade.end {
      inset-inline-end: 0;
      background: linear-gradient(to left, var(--_surface) 25%, transparent);
    }
    :host(:dir(rtl)) .fade {
      transform: scaleX(-1);
    }
    /* Wrapping rows (recent searches): centered lines, nothing to scroll. */
    :host([wrap]) .scroller {
      flex-wrap: wrap;
      justify-content: center;
      column-gap: 6px;
      row-gap: 0;
      overflow: visible;
    }
    :host([wrap]) .fade {
      display: none;
    }
    :host([fade-start]) .fade.start,
    :host([fade-end]) .fade.end {
      opacity: 1;
    }
    @media (prefers-reduced-motion: reduce) {
      .fade {
        transition: none;
      }
    }
  `;
}

if (!customElements.get(CHIP_ROW_TAG)) customElements.define(CHIP_ROW_TAG, MasshaChipRow);

declare global {
  interface HTMLElementTagNameMap {
    "massha-chip-row": MasshaChipRow;
  }
}
