// Helpers of the panel layout tests: a ResizeObserver stand-in (happy-dom's never reports), a
// settle that waits through nested shadow roots, and a card factory with a given width.

import "../helpers/dom.ts";
import { MasshaCard } from "../../src/massha-card.ts";
import type { MasshaPanelLayout } from "../../src/panel/layout.ts";
import { deepActiveElement } from "../../src/panel/layout/focus.ts";
import type { MasshaCardConfig } from "../../src/types.ts";
import { fakeHass, type FakeHass } from "../helpers/fixtures.ts";

type Callback = (entries: ResizeObserverEntry[], observer: ResizeObserver) => void;

/** Records observers; `fire(width)` reports a new content width for the observed element. */
export class FakeResizeObserver {
  static instances: FakeResizeObserver[] = [];
  readonly targets: Element[] = [];
  disconnected = false;
  private readonly callback: Callback;

  constructor(callback: Callback) {
    this.callback = callback;
    FakeResizeObserver.instances.push(this);
  }

  observe(el: Element): void {
    this.targets.push(el);
    this.disconnected = false;
  }

  unobserve(): void {}

  disconnect(): void {
    this.disconnected = true;
  }

  fire(width: number, height = 600): void {
    const target = this.targets[0]!;
    const entry = {
      target,
      contentRect: { width, height, top: 0, left: 0, right: width, bottom: height, x: 0, y: 0 },
      contentBoxSize: [{ inlineSize: width, blockSize: height }],
      borderBoxSize: [{ inlineSize: width, blockSize: height }],
      devicePixelContentBoxSize: [],
    } as unknown as ResizeObserverEntry;
    this.callback([entry], this as unknown as ResizeObserver);
  }

  /** The live observer watching `el`. */
  static of(el: Element): FakeResizeObserver | undefined {
    return [...FakeResizeObserver.instances].reverse().find((o) => !o.disconnected && o.targets.includes(el));
  }
}

let original: unknown;

/** Installs FakeResizeObserver as the global ResizeObserver (call in before()). */
export function installResizeObserver(): void {
  original = (globalThis as { ResizeObserver?: unknown }).ResizeObserver;
  Object.defineProperty(globalThis, "ResizeObserver", { value: FakeResizeObserver, configurable: true, writable: true });
  FakeResizeObserver.instances = [];
}

/** Restores the previous global ResizeObserver (call in after()). */
export function restoreResizeObserver(): void {
  Object.defineProperty(globalThis, "ResizeObserver", { value: original, configurable: true, writable: true });
}

type Updating = Element & { updateComplete?: Promise<unknown> };

function collect(root: Element | ShadowRoot, out: Updating[]): void {
  for (const el of root.querySelectorAll("*")) {
    out.push(el as Updating);
    if (el.shadowRoot) collect(el.shadowRoot, out);
  }
}

/** Waits until the card and every element in its nested shadow roots has rendered. */
export async function deepSettle(el: Updating, rounds = 4): Promise<void> {
  for (let i = 0; i < rounds; i++) {
    const all: Updating[] = [el];
    if (el.shadowRoot) collect(el.shadowRoot, all);
    await Promise.all(all.map((n) => n.updateComplete));
    await new Promise((r) => setTimeout(r, 0));
  }
}

export const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

/** Reports `width` for the card and waits for the new layout. */
export async function resize(card: MasshaCard, width: number): Promise<void> {
  const observer = FakeResizeObserver.of(card);
  if (!observer) throw new Error("the card observes no size");
  observer.fire(width);
  await frame();
  await deepSettle(card);
}

/** A card in the document, then resized to `width` (0: not measured). */
export async function mountCard(
  config: Partial<MasshaCardConfig> = {},
  width = 0,
  hass: FakeHass = fakeHass({ language: "de" }),
): Promise<{ el: MasshaCard; hass: FakeHass }> {
  const el = document.createElement("massha-card") as MasshaCard;
  el.setConfig({ type: "custom:massha-card", ...config });
  el.hass = hass;
  document.body.append(el);
  await deepSettle(el);
  if (width > 0) await resize(el, width);
  return { el, hass };
}

export function layoutOf(card: MasshaCard): MasshaPanelLayout {
  const layout = card.shadowRoot!.querySelector<MasshaPanelLayout>("massha-panel-layout");
  if (!layout) throw new Error("no panel layout");
  return layout;
}

/** The element in the content area (middle column, or between home link and mini player). */
export function contentView(card: MasshaCard): HTMLElement | null {
  return layoutOf(card).shadowRoot!.querySelector<HTMLElement>(".content > *");
}

/** The full-card player overlay (null when closed). */
export function overlay(card: MasshaCard): HTMLElement | null {
  return layoutOf(card).shadowRoot!.querySelector<HTMLElement>(".full");
}

export function inLayout<T extends Element = HTMLElement>(card: MasshaCard, selector: string): T | null {
  return layoutOf(card).shadowRoot!.querySelector<T>(selector);
}

/**
 * The deeply focused element (null: none or the body). Through deepActiveElement(): happy-dom throws
 * when asked for the activeElement of a shadow root whose host itself has the focus.
 */
export function deepActive(): Element | null {
  return deepActiveElement() ?? null;
}

export function key(target: EventTarget, k: string, init: KeyboardEventInit = {}): KeyboardEvent {
  const ev = new KeyboardEvent("keydown", { key: k, bubbles: true, composed: true, cancelable: true, ...init });
  target.dispatchEvent(ev);
  return ev;
}
