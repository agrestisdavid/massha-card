// Shared scroll container with pointer-only arrows for horizontal media collections.

import { css, html, type TemplateResult } from "lit";
import { CARD_BG, OUTLINE } from "./styles.ts";

const SCROLL_PREV_ICON = "mdi:chevron-left";
const SCROLL_NEXT_ICON = "mdi:chevron-right";
/** An arrow scrolls by this share of the visible row (at least SCROLL_MIN_STEP_PX). */
const SCROLL_STEP_SHARE = 0.8;
const SCROLL_MIN_STEP_PX = 120;

/**
 * Marks the ends of a row on its wrapper (attributes `at-start` / `at-end`), so the arrows show
 * only where the row can scroll. Set directly: no re-render of the view.
 */
function updateScrollEdges(scroller: HTMLElement | null | undefined): void {
  const wrap = scroller?.parentElement;
  if (!scroller || !wrap) return;
  const max = scroller.scrollWidth - scroller.clientWidth;
  const pos = Math.abs(scroller.scrollLeft);
  wrap.toggleAttribute("at-start", pos <= 1);
  wrap.toggleAttribute("at-end", pos >= max - 1);
}

/** Scrolls a row by about one visible width (`direction` 1: towards the end; RTL aware). */
function scrollRowBy(scroller: HTMLElement, direction: -1 | 1): void {
  const rtl = getComputedStyle(scroller).direction === "rtl" ? -1 : 1;
  const reduce = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const left = direction * rtl * Math.max(SCROLL_MIN_STEP_PX, scroller.clientWidth * SCROLL_STEP_SHARE);
  scroller.scrollBy({ left, behavior: reduce ? "auto" : "smooth" });
}

function scrollerOf(wrap: Element | null | undefined): HTMLElement | null {
  return wrap?.querySelector<HTMLElement>(".scroll-x") ?? null;
}

const onPointerEnter = (ev: Event): void => updateScrollEdges(scrollerOf(ev.currentTarget as Element));
/** `scroll` does not bubble: the wrapper listens in the capture phase. */
const onScroll = {
  handleEvent(ev: Event): void {
    const target = ev.target as HTMLElement | null;
    if (target?.classList?.contains("scroll-x")) updateScrollEdges(target);
  },
  capture: true,
  passive: true,
};
const onArrow = (direction: -1 | 1) => (ev: Event) => {
  const scroller = scrollerOf((ev.currentTarget as Element).parentElement);
  if (scroller) scrollRowBy(scroller, direction);
};
const onPrev = onArrow(-1);
const onNext = onArrow(1);

/**
 * Wraps a row (an element with the class `scroll-x`) with the arrow buttons and the end marks.
 * `kind` is an extra class of the wrapper ("tile-row": arrows centered on the covers).
 */
export function scrollRow(row: TemplateResult, kind = ""): TemplateResult {
  return html`<div class="scroll-row ${kind}" at-start @pointerenter=${onPointerEnter} @scroll=${onScroll}>
    ${row}
    <button class="scroll-btn prev" type="button" tabindex="-1" aria-hidden="true" @click=${onPrev}>
      <ha-icon icon=${SCROLL_PREV_ICON}></ha-icon>
    </button>
    <button class="scroll-btn next" type="button" tabindex="-1" aria-hidden="true" @click=${onNext}>
      <ha-icon icon=${SCROLL_NEXT_ICON}></ha-icon>
    </button>
  </div>`;
}

/** Style of the rows and their arrows; the views add padding, gaps and the layout of the row. */
export const scrollRowStyles = css`
  .scroll-row {
    position: relative;
  }
  .scroll-x {
    overflow-x: auto;
    overflow-y: hidden;
    overscroll-behavior-x: contain;
    scroll-snap-type: x proximity;
    scrollbar-width: none;
  }
  .scroll-x::-webkit-scrollbar {
    display: none;
  }
  .scroll-x > * {
    scroll-snap-align: start;
  }
  /* Arrow buttons: only with a fine pointer that can hover, only while the pointer is over the
     row and only towards a side with more items. */
  .scroll-btn {
    position: absolute;
    top: calc(50% - 20px);
    z-index: 1;
    display: none;
    align-items: center;
    justify-content: center;
    width: 40px;
    height: 40px;
    padding: 0;
    margin: 0;
    border: 1px solid ${OUTLINE};
    border-radius: 50%;
    background: ${CARD_BG};
    color: var(--primary-text-color);
    box-shadow: var(--ha-card-box-shadow, none);
    cursor: pointer;
    --mdc-icon-size: 24px;
  }
  /* Tiles: centered on the covers. */
  .scroll-row.tile-row .scroll-btn {
    top: calc(var(--massha-tile-size, 140px) / 2 - 20px);
  }
  .scroll-btn ha-icon {
    display: flex;
  }
  .scroll-btn:hover {
    background: color-mix(in srgb, var(--primary-text-color) 8%, ${CARD_BG});
  }
  .scroll-btn.prev {
    inset-inline-start: 4px;
  }
  .scroll-btn.next {
    inset-inline-end: 4px;
  }
  .scroll-btn ha-icon:dir(rtl) {
    transform: scaleX(-1);
  }
  @media (hover: hover) and (pointer: fine) {
    .scroll-row:hover .scroll-btn {
      display: flex;
    }
    .scroll-row[at-start] .scroll-btn.prev,
    .scroll-row[at-end] .scroll-btn.next {
      display: none;
    }
  }
`;
