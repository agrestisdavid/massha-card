// <massha-slider>: theme-colored slider for progress and volume.
// - Pointer: drag shows the value in a bubble; `value-change` fires on release only.
// - Keyboard: arrows (step), PageUp/PageDown (10 steps), Home/End; `value-change` fires
//   on key release.
// - `value-input` fires while the value is being changed.
// The shown value stays at the committed value until `value` follows (or 2 s pass).
// - The whole height (--massha-slider-height, 40 px) is the touch target; the track stays 4 px.
// - `steady`: a value that changes by itself (playback position) is not re-announced every
//   second while the slider has the focus; the accessible value follows only the user's input.

import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { ACCENT_TINT, RAIL, focusRingRule } from "./styles.ts";
import { styleMap } from "lit/directives/style-map.js";

export interface SliderChangeDetail {
  value: number;
}

declare global {
  interface HTMLElementEventMap {
    "value-change": CustomEvent<SliderChangeDetail>;
    "value-input": CustomEvent<SliderChangeDetail>;
  }
}

const HOLD_COMMITTED_MS = 2000;

/** Rounds to the step grid (anchored at min) and clamps to min…max. */
export function clampToStep(value: number, min: number, max: number, step: number): number {
  if (!Number.isFinite(value)) return min;
  const lo = Math.min(min, max);
  const hi = Math.max(min, max);
  const stepped = step > 0 ? lo + Math.round((value - lo) / step) * step : value;
  const clamped = Math.min(hi, Math.max(lo, stepped));
  // Avoid float noise like 0.30000000000000004.
  const decimals = step > 0 && step < 1 ? Math.min(10, String(step).split(".")[1]?.length ?? 0) : 0;
  return decimals > 0 ? Number(clamped.toFixed(decimals)) : clamped;
}

/** Value for a position ratio 0…1 along the track. */
export function valueFromRatio(ratio: number, min: number, max: number, step: number): number {
  const r = Math.min(1, Math.max(0, Number.isFinite(ratio) ? ratio : 0));
  return clampToStep(min + r * (max - min), min, max, step);
}

/** Ratio 0…1 of a value. */
export function ratioOf(value: number, min: number, max: number): number {
  if (max === min) return 0;
  return Math.min(1, Math.max(0, (value - min) / (max - min)));
}

/** New value for a key press, or undefined when the key is not handled. */
export function valueForKey(
  key: string,
  value: number,
  min: number,
  max: number,
  step: number,
  keyStep: number = step,
): number | undefined {
  const s = keyStep > 0 ? keyStep : step > 0 ? step : (max - min) / 100;
  switch (key) {
    case "ArrowRight":
    case "ArrowUp":
      return clampToStep(value + s, min, max, step);
    case "ArrowLeft":
    case "ArrowDown":
      return clampToStep(value - s, min, max, step);
    case "PageUp":
      return clampToStep(value + s * 10, min, max, step);
    case "PageDown":
      return clampToStep(value - s * 10, min, max, step);
    case "Home":
      return min;
    case "End":
      return max;
    default:
      return undefined;
  }
}

export class MasshaSlider extends LitElement {
  static override properties = {
    value: { type: Number },
    min: { type: Number },
    max: { type: Number },
    step: { type: Number },
    disabled: { type: Boolean, reflect: true },
    label: {},
    keyStep: { type: Number, attribute: "key-step" },
    steady: { type: Boolean },
    formatValue: { attribute: false },
    formatValueText: { attribute: false },
    _pending: { state: true },
    _active: { state: true },
    _ariaHold: { state: true },
  };

  declare value: number;
  declare min: number;
  declare max: number;
  declare step: number;
  declare disabled: boolean;
  /** Accessible name. */
  declare label: string;
  /** Step of the arrow keys (PageUp/PageDown: ten of them); default `step`. */
  declare keyStep: number | undefined;
  /** Keep the accessible value still while focused and not operated. */
  declare steady: boolean;
  /** Formats the bubble text (and aria-valuetext without formatValueText). */
  declare formatValue: ((value: number) => string) | undefined;
  /** Formats aria-valuetext, e.g. "1:15 of 3:34". */
  declare formatValueText: ((value: number) => string) | undefined;
  /** Accessible value while focused (steady sliders). */
  declare _ariaHold: number | undefined;
  /** Value shown instead of `value` (while dragging / until `value` follows a commit). */
  declare _pending: number | undefined;
  /** Dragging or keying: the bubble is visible. */
  declare _active: boolean;

  private dragging = false;
  private keying = false;
  private holdTimer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    super();
    this.value = 0;
    this.min = 0;
    this.max = 100;
    this.step = 1;
    this.disabled = false;
    this.label = "";
    this.keyStep = undefined;
    this.steady = false;
    this._pending = undefined;
    this._active = false;
    this._ariaHold = undefined;
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    if (this.holdTimer !== undefined) clearTimeout(this.holdTimer);
  }

  /** The value currently shown. */
  get shownValue(): number {
    return clampToStep(this._pending ?? this.value, this.min, this.max, this.step);
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    // A new value from outside ends the "hold committed value" phase.
    if (changed.has("value") && !this.dragging && !this.keying && this._pending !== undefined && !this._active) {
      this._pending = undefined;
    }
  }

  private emit(type: "value-change" | "value-input", value: number): void {
    this.dispatchEvent(new CustomEvent<SliderChangeDetail>(type, { detail: { value }, bubbles: true, composed: true }));
  }

  private setPending(value: number): void {
    if (this._pending === value) return;
    this._pending = value;
    this.emit("value-input", value);
  }

  private commit(): void {
    const value = this._pending;
    this._active = false;
    if (this.steady && this._ariaHold !== undefined && value !== undefined) this._ariaHold = value;
    if (value === undefined) return;
    if (this.holdTimer !== undefined) clearTimeout(this.holdTimer);
    this.holdTimer = setTimeout(() => {
      this._pending = undefined;
    }, HOLD_COMMITTED_MS);
    if (value !== clampToStep(this.value, this.min, this.max, this.step)) this.emit("value-change", value);
    else this._pending = undefined;
  }

  private valueAt(clientX: number): number {
    const track = this.renderRoot.querySelector(".slider") as HTMLElement | null;
    const rect = track?.getBoundingClientRect();
    if (!rect || rect.width === 0) return this.shownValue;
    const rtl = getComputedStyle(this).direction === "rtl";
    let ratio = (clientX - rect.left) / rect.width;
    if (rtl) ratio = 1 - ratio;
    return valueFromRatio(ratio, this.min, this.max, this.step);
  }

  private onPointerDown(ev: PointerEvent): void {
    if (this.disabled || (ev.pointerType === "mouse" && ev.button !== 0)) return;
    const target = ev.currentTarget as HTMLElement;
    target.setPointerCapture?.(ev.pointerId);
    target.focus({ preventScroll: true });
    this.dragging = true;
    this._active = true;
    this.setPending(this.valueAt(ev.clientX));
  }

  private onPointerMove(ev: PointerEvent): void {
    if (!this.dragging) return;
    this.setPending(this.valueAt(ev.clientX));
  }

  private onPointerUp(ev: PointerEvent): void {
    if (!this.dragging) return;
    this.setPending(this.valueAt(ev.clientX));
    this.dragging = false;
    this.commit();
  }

  private onPointerCancel(): void {
    if (!this.dragging) return;
    this.dragging = false;
    this._active = false;
    this._pending = undefined;
  }

  private onKeyDown(ev: KeyboardEvent): void {
    if (this.disabled) return;
    const rtl = getComputedStyle(this).direction === "rtl";
    const key = rtl && ev.key === "ArrowLeft" ? "ArrowRight" : rtl && ev.key === "ArrowRight" ? "ArrowLeft" : ev.key;
    const next = valueForKey(key, this.shownValue, this.min, this.max, this.step, this.keyStep);
    if (next === undefined) return;
    ev.preventDefault();
    this.keying = true;
    this._active = true;
    this.setPending(next);
  }

  private onKeyUp(ev: KeyboardEvent): void {
    if (!this.keying || valueForKey(ev.key, 0, this.min, this.max, this.step) === undefined) return;
    this.keying = false;
    this.commit();
  }

  private onFocus(): void {
    if (this.steady) this._ariaHold = this.shownValue;
  }

  private onBlur(): void {
    if (this.keying) {
      this.keying = false;
      this.commit();
    }
    this._ariaHold = undefined;
  }

  protected override render() {
    const value = this.shownValue;
    const ratio = ratioOf(value, this.min, this.max);
    const text = this.formatValue ? this.formatValue(value) : String(value);
    // Steady: while focused and not operated, the accessible value stays where it was.
    const ariaValue = this._active || this._ariaHold === undefined ? value : this._ariaHold;
    const ariaText = (this.formatValueText ?? this.formatValue)?.(ariaValue) ?? String(ariaValue);
    return html`
      <div
        class="slider"
        role="slider"
        tabindex=${this.disabled ? -1 : 0}
        aria-label=${this.label || nothing}
        aria-valuemin=${this.min}
        aria-valuemax=${this.max}
        aria-valuenow=${ariaValue}
        aria-valuetext=${ariaText}
        aria-disabled=${this.disabled ? "true" : "false"}
        style=${styleMap({ "--ratio": String(ratio) })}
        @pointerdown=${this.onPointerDown}
        @pointermove=${this.onPointerMove}
        @pointerup=${this.onPointerUp}
        @pointercancel=${this.onPointerCancel}
        @lostpointercapture=${this.onPointerCancel}
        @keydown=${this.onKeyDown}
        @keyup=${this.onKeyUp}
        @focus=${this.onFocus}
        @blur=${this.onBlur}
      >
        <div class="track"><div class="fill"></div></div>
        <div class="thumb"></div>
        ${this._active ? html`<div class="bubble" aria-hidden="true">${text}</div>` : nothing}
      </div>
    `;
  }

  static override styles = css`
    :host {
      display: block;
      --massha-slider-height: 40px;
      --massha-slider-track: 4px;
      --massha-slider-thumb: 14px;
    }
    .slider {
      --slider-center-x: -50%;
      position: relative;
      height: var(--massha-slider-height);
      touch-action: pan-y;
      cursor: pointer;
      outline: none;
      -webkit-tap-highlight-color: transparent;
    }
    .slider:dir(rtl) {
      --slider-center-x: 50%;
    }
    :host([disabled]) .slider {
      cursor: default;
    }
    .track {
      position: absolute;
      left: 0;
      right: 0;
      top: 50%;
      height: var(--massha-slider-track);
      transform: translateY(-50%);
      border-radius: var(--massha-slider-track);
      background: ${RAIL};
      overflow: hidden;
    }
    .fill {
      height: 100%;
      width: calc(var(--ratio) * 100%);
      background: var(--primary-color);
    }
    :host([disabled]) .fill {
      background: var(--disabled-text-color);
    }
    .thumb {
      position: absolute;
      top: 50%;
      inset-inline-start: calc(var(--ratio) * 100%);
      width: var(--massha-slider-thumb);
      height: var(--massha-slider-thumb);
      border-radius: 50%;
      background: var(--primary-color);
      transform: translate(var(--slider-center-x), -50%);
      transition: transform 120ms ease;
    }
    :host([disabled]) .thumb {
      background: var(--disabled-text-color);
    }
    .slider:hover .thumb,
    .slider:active .thumb {
      transform: translate(var(--slider-center-x), -50%) scale(1.2);
    }
    .slider:focus-visible .thumb {
      ${focusRingRule}
    }
    .bubble {
      position: absolute;
      bottom: calc(100% + 2px);
      inset-inline-start: calc(var(--ratio) * 100%);
      transform: translateX(var(--slider-center-x));
      padding: 2px 8px;
      border-radius: 6px;
      /* Labelled, so tinted like a pressed chip instead of filled with the accent. */
      border: 1px solid var(--primary-color);
      background: ${ACCENT_TINT};
      color: var(--primary-text-color);
      font-variant-numeric: tabular-nums;
      font-size: 0.75rem;
      line-height: 1.5;
      white-space: nowrap;
      pointer-events: none;
    }
    @media (prefers-reduced-motion: reduce) {
      .thumb {
        transition: none;
      }
      .slider:hover .thumb,
      .slider:active .thumb {
        transform: translate(var(--slider-center-x), -50%);
      }
    }
  `;
}

if (!customElements.get("massha-slider")) customElements.define("massha-slider", MasshaSlider);

declare global {
  interface HTMLElementTagNameMap {
    "massha-slider": MasshaSlider;
  }
}
