// Shared controls and theme-derived surfaces. Keep text and accent colors unchanged.

import { css, unsafeCSS } from "lit";

/**
 * Share of the text color mixed into --secondary-background-color for surfaces (search field,
 * chips, placeholders, rows, menus, hint). Some themes set the secondary background equal to the
 * card color; the mix keeps surfaces visible there and barely changes other themes.
 */
export const SURFACE_TEXT_PCT = 6;
/** Share of the text color for slider and progress rails over the card. */
export const RAIL_TEXT_PCT = 16;
/** Accent share of a pressed chip's tint (over the surface); its text keeps --primary-text-color. */
export const CHIP_TINT_PCT = 20;
/** Accent share of the active tab's pill (over the card). */
export const TAB_TINT_PCT = 18;

/** Value of --massha-surface, set once on the card's ha-card. */
export const surfaceDefinition = css`color-mix(in srgb, var(--secondary-background-color), var(--primary-text-color) ${unsafeCSS(SURFACE_TEXT_PCT)}%)`;
/** Surface color for use in any component (outside the card: the plain secondary background). */
export const SURFACE = css`var(--massha-surface, var(--secondary-background-color))`;
/** Card background (menus, fields and the sticky search area sit on it). */
export const CARD_BG = css`var(--ha-card-background, var(--card-background-color))`;
/** Rail of sliders and progress bars. */
export const RAIL = css`color-mix(in srgb, var(--primary-text-color) ${unsafeCSS(RAIL_TEXT_PCT)}%, transparent)`;
/**
 * Outline of menus and fields on the card background: mixed from the text color like
 * the rails, so it stays visible where --divider-color is very weak.
 */
export const OUTLINE = RAIL;
/** Accent tint of pressed chips and labelled buttons on the accent, over the surface. */
export const ACCENT_TINT = css`color-mix(in srgb, var(--primary-color) ${unsafeCSS(CHIP_TINT_PCT)}%, ${SURFACE})`;
export const ACCENT_TINT_HOVER = css`color-mix(in srgb, var(--primary-color) ${unsafeCSS(CHIP_TINT_PCT + 6)}%, ${SURFACE})`;

/** Width of each of the two focus rings (px). */
const FOCUS_RING_PX = 2;

/**
 * Keyboard focus, from unchanged theme colors only: a ring in --primary-text-color hugs the
 * element, the accent ring lies outside it. The text-color ring keeps the indicator at ≥ 3:1
 * against the card in every theme, also where the accent is light. Use inside `:focus-visible`.
 */
export const focusRingRule = css`
  outline: ${unsafeCSS(FOCUS_RING_PX)}px solid var(--primary-color);
  outline-offset: ${unsafeCSS(FOCUS_RING_PX)}px;
  box-shadow: 0 0 0 ${unsafeCSS(FOCUS_RING_PX)}px var(--primary-text-color);
`;

/**
 * The same two rings inside the element (rows, menu options, items that sit edge to edge):
 * accent on the outer edge, the text-color ring within. Inset shadows lie below the content, so
 * the element needs at least 4 px of padding.
 */
export const focusRingInsetRule = css`
  outline: ${unsafeCSS(FOCUS_RING_PX)}px solid var(--primary-color);
  outline-offset: -${unsafeCSS(FOCUS_RING_PX)}px;
  box-shadow: inset 0 0 0 ${unsafeCSS(2 * FOCUS_RING_PX)}px var(--primary-text-color);
`;

/**
 * Second cue of a pressed toggle besides the accent tint: a thin ring in the text color
 * inside the shape, so the width stays the same.
 */
export const PRESSED_RING = css`inset 0 0 0 1.5px var(--primary-text-color)`;

export const iconButtonStyles = css`
  .icon-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: none;
    width: 40px;
    height: 40px;
    padding: 0;
    margin: 0;
    border: none;
    border-radius: 50%;
    background: transparent;
    color: var(--primary-text-color);
    cursor: pointer;
    font: inherit;
    --mdc-icon-size: 24px;
    -webkit-tap-highlight-color: transparent;
  }
  .icon-btn.secondary {
    color: var(--secondary-text-color);
  }
  .icon-btn:hover {
    background: color-mix(in srgb, var(--primary-text-color) 8%, transparent);
  }
  .icon-btn:active {
    background: color-mix(in srgb, var(--primary-text-color) 14%, transparent);
  }
  .icon-btn:focus-visible {
    ${focusRingRule}
  }
  .icon-btn[disabled] {
    color: var(--disabled-text-color);
    background: transparent;
    cursor: default;
  }
  /* The one filled accent surface: the round play button without text. */
  .icon-btn.accent {
    background: var(--primary-color);
    color: var(--text-primary-color);
  }
  .icon-btn.accent:hover {
    background: color-mix(in srgb, var(--primary-color) 88%, var(--primary-text-color));
  }
  .icon-btn.accent:active {
    background: color-mix(in srgb, var(--primary-color) 76%, var(--primary-text-color));
  }
`;

/**
 * Text buttons shared by views (retry, load more, "Search everywhere", "Open search", "Turn on"):
 * one shape. Label in the text color on the surface, an optional icon in the accent.
 * `aria-disabled="true"` while an action runs keeps the button focusable.
 */
export const textButtonStyles = css`
  .text-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    min-height: 40px;
    margin: 0;
    padding: 0 18px;
    border: none;
    border-radius: 20px;
    background: ${SURFACE};
    color: var(--primary-text-color);
    font: inherit;
    font-size: 0.875rem;
    font-weight: 500;
    line-height: 1.2;
    cursor: pointer;
    --mdc-icon-size: 18px;
    -webkit-tap-highlight-color: transparent;
  }
  .text-btn ha-icon {
    display: flex;
    margin-inline-start: -4px;
    color: var(--primary-color);
  }
  .text-btn:hover {
    background: color-mix(in srgb, var(--primary-text-color) 8%, ${SURFACE});
  }
  .text-btn:active {
    background: color-mix(in srgb, var(--primary-text-color) 14%, ${SURFACE});
  }
  .text-btn:focus-visible {
    ${focusRingRule}
  }
  .text-btn[aria-disabled="true"] {
    cursor: progress;
  }
  .text-btn[aria-disabled="true"]:hover,
  .text-btn[aria-disabled="true"]:active {
    background: ${SURFACE};
  }
  .text-btn.quiet {
    background: transparent;
  }
  .text-btn.quiet:hover {
    background: color-mix(in srgb, var(--primary-text-color) 8%, transparent);
  }
`;

/** Centered empty/loading/error state (icon, title, text, action): one look in every view. */
export const placeholderStyles = css`
  :host {
    display: block;
  }
  .placeholder {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    min-height: 12rem;
    padding: 24px 16px;
    box-sizing: border-box;
    text-align: center;
    color: var(--secondary-text-color);
  }
  .placeholder > ha-icon,
  .state-icon {
    display: flex;
    --mdc-icon-size: 40px;
  }
  .placeholder .title {
    max-width: 100%;
    overflow-wrap: anywhere;
    color: var(--primary-text-color);
    font-size: 1.125rem;
    font-weight: 500;
    line-height: 1.35;
  }
  .placeholder .text {
    max-width: 28rem;
    font-size: 0.875rem;
    line-height: 1.45;
    overflow-wrap: anywhere;
  }
  .placeholder .text-btn {
    margin-top: 4px;
  }
  .placeholder.error > ha-icon,
  .placeholder.error > .state-icon {
    color: var(--error-color);
  }
  .placeholder.warning > ha-icon,
  .placeholder.warning > .state-icon {
    color: var(--warning-color);
  }
`;

/** Skeleton rows while a list loads: same height as real rows, calm pulse. */
export const skeletonStyles = css`
  .sk-row {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 60px;
    padding: 0 8px;
  }
  .sk-cover {
    flex: none;
    width: var(--sk-cover, 48px);
    height: var(--sk-cover, 48px);
    border-radius: 6px;
    background: ${SURFACE};
  }
  .sk-lines {
    flex: 1 1 auto;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .sk-line {
    width: 58%;
    height: 12px;
    border-radius: 6px;
    background: ${SURFACE};
  }
  .sk-line.short {
    width: 34%;
  }
  .sk-row:nth-child(2n) .sk-line {
    width: 46%;
  }
  .sk-row:nth-child(3n) .sk-line.short {
    width: 28%;
  }
  @media (prefers-reduced-motion: no-preference) {
    .sk-row {
      animation: massha-pulse 1.4s ease-in-out infinite;
    }
  }
  @keyframes massha-pulse {
    50% {
      opacity: 0.5;
    }
  }
`;

/**
 * Text field on the card background with a thin outline (search and library filter): 44 px high, 16 px text (iOS does not zoom), placeholder in the unchanged secondary text
 * color on the card (≥ 4.5:1 in the HA default themes, where the surface was 3.4:1).
 */
export const fieldStyles = css`
  .field {
    display: flex;
    align-items: center;
    gap: 4px;
    height: 44px;
    box-sizing: border-box;
    padding: 0 2px 0 12px;
    border: 1px solid ${OUTLINE};
    border-radius: 22px;
    background: ${CARD_BG};
    color: var(--secondary-text-color);
    cursor: text;
    --mdc-icon-size: 22px;
  }
  .field:focus-within {
    ${focusRingRule}
  }
  .field > ha-icon {
    flex: none;
    display: flex;
  }
  .field input {
    flex: 1 1 auto;
    min-width: 0;
    height: 100%;
    margin: 0;
    padding: 0 6px;
    border: none;
    outline: none;
    background: transparent;
    color: var(--primary-text-color);
    caret-color: var(--primary-color);
    font: inherit;
    /* 16px keeps iOS from zooming in on focus. */
    font-size: 1rem;
    -webkit-appearance: none;
    appearance: none;
  }
  .field input::placeholder {
    color: var(--secondary-text-color);
    opacity: 1;
  }
  .field input::-webkit-search-cancel-button,
  .field input::-webkit-search-decoration {
    -webkit-appearance: none;
    appearance: none;
  }
  .field .icon-btn {
    --mdc-icon-size: 20px;
  }
`;

/**
 * Menus and listboxes (player menu, sort menu, play sheet) on the card background with a visible
 * outline. Options: hover tints lightly; keyboard focus shows the inset rings instead
 * of a tint, so secondary text keeps its contrast.
 */
export const menuStyles = css`
  .menu-surface {
    box-sizing: border-box;
    border: 1px solid ${OUTLINE};
    border-radius: var(--ha-card-border-radius, 12px);
    background: ${CARD_BG};
    box-shadow: var(--ha-card-box-shadow, none);
    color: var(--primary-text-color);
  }
  .menu-option {
    display: flex;
    align-items: center;
    gap: 12px;
    width: 100%;
    margin: 0;
    border: none;
    background: transparent;
    color: var(--primary-text-color);
    font: inherit;
    text-align: start;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }
  .menu-option:hover {
    background: color-mix(in srgb, var(--primary-text-color) 4%, transparent);
  }
  .menu-option:active {
    background: color-mix(in srgb, var(--primary-text-color) 10%, transparent);
  }
  .menu-option:focus-visible {
    ${focusRingInsetRule}
  }
`;

/** Group heading and “Show all” button shared by Favorites and Search. */
export const groupHeadingActions = css`h3 {
    margin: 0;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--primary-text-color);
    font-size: 1rem;
    font-weight: 500;
    line-height: 1.3;
  }
  .show-all {
    flex: none;
    display: inline-flex;
    align-items: center;
    gap: 2px;
    height: 40px;
    margin: 0;
    padding: 0 6px 0 12px;
    border: none;
    border-radius: 20px;
    background: transparent;
    color: var(--secondary-text-color);
    font: inherit;
    font-size: 0.875rem;
    cursor: pointer;
    --mdc-icon-size: 18px;
    -webkit-tap-highlight-color: transparent;
  }
  .show-all ha-icon {
    display: flex;
  }
  .show-all ha-icon:dir(rtl) {
    transform: scaleX(-1);
  }
  .show-all:hover {
    color: var(--primary-text-color);
    background: color-mix(in srgb, var(--primary-text-color) 6%, transparent);
  }
  .show-all:active {
    background: color-mix(in srgb, var(--primary-text-color) 12%, transparent);
  }
  .show-all:focus-visible {
    ${focusRingRule}
  }`;

/** Layout shared by favorites, discover, radio and audiobooks. */
export const collectionStyles = css`
  .head {
    flex: none;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    min-height: 48px;
    padding: 8px calc(var(--collection-pad) - 4px) 0 var(--collection-pad);
  }
  .scroll {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding-bottom: 16px;
  }
  .tiles {
    display: flex;
    gap: 4px;
    scroll-padding-inline: calc(var(--collection-pad) - 6px);
    padding: 0 calc(var(--collection-pad) - 6px) 4px;
  }
  .sk-tiles {
    display: flex;
    gap: 4px;
    overflow: hidden;
    padding: 0 calc(var(--collection-pad) - 6px) 4px;
  }
  .sk-tile {
    flex: none;
    display: flex;
    flex-direction: column;
    gap: 8px;
    width: var(--massha-tile-size);
    box-sizing: border-box;
    padding: 6px 6px 8px;
  }
  .sk-tile .sk-art {
    width: 100%;
    aspect-ratio: 1;
    border-radius: 8px;
    background: ${SURFACE};
  }
  .sk-tile .sk-line {
    height: 12px;
    width: 76%;
  }
  .sk-tile .sk-line.short {
    width: 48%;
  }
  :is(.group-error, .shelf-error) {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 4px 10px;
    padding: 4px var(--collection-pad) 8px;
    color: var(--secondary-text-color);
    font-size: 0.875rem;
    line-height: 1.4;
    --mdc-icon-size: 20px;
  }
  :is(.group-error, .shelf-error) > ha-icon {
    display: flex;
    color: var(--error-color);
  }
  :is(.group-error, .shelf-error) .msg {
    flex: 1 1 12rem;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  :is(.group-error, .shelf-error) .text-btn {
    flex: none;
  }
  .placeholder {
    min-height: 16rem;
  }
  @media (prefers-reduced-motion: no-preference) {
    .sk-tile {
      animation: massha-pulse 1.4s ease-in-out infinite;
    }
  }
`;

export const visuallyHidden = css`
  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
    border: 0;
  }
`;

/**
 * Chips (filters, categories, recent searches): `<button class="chip"><span class="chip-pill">`.
 * The button is the 40 px touch target, the chip-pill the visible 32 px shape. A pressed chip
 * (aria-pressed="true") is tinted with the accent, keeps the text color (never text in
 * --primary-color) and has a thin ring in the text color as a second cue; the
 * weight stays, so no chip changes width.
 */
export const chipStyles = css`
  .chip {
    flex: none;
    display: inline-flex;
    align-items: center;
    min-width: 40px;
    max-width: 100%;
    height: 40px;
    margin: 0;
    padding: 0;
    border: none;
    background: transparent;
    color: var(--primary-text-color);
    font: inherit;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }
  .chip .chip-pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    max-width: 100%;
    box-sizing: border-box;
    height: 32px;
    padding: 0 14px;
    border-radius: 16px;
    background: ${SURFACE};
    font-size: 0.875rem;
    line-height: 1;
    white-space: nowrap;
  }
  .chip:hover .chip-pill {
    background: color-mix(in srgb, var(--primary-text-color) 8%, ${SURFACE});
  }
  .chip:active .chip-pill {
    background: color-mix(in srgb, var(--primary-text-color) 14%, ${SURFACE});
  }
  .chip[aria-pressed="true"] .chip-pill {
    background: ${ACCENT_TINT};
    color: var(--primary-text-color);
    box-shadow: ${PRESSED_RING};
  }
  .chip[aria-pressed="true"]:hover .chip-pill {
    background: ${ACCENT_TINT_HOVER};
  }
  .chip:focus-visible {
    outline: none;
  }
  .chip:focus-visible .chip-pill {
    ${focusRingRule}
  }
  .chip[aria-pressed="true"]:focus-visible .chip-pill {
    box-shadow:
      ${PRESSED_RING},
      0 0 0 ${unsafeCSS(FOCUS_RING_PX)}px var(--primary-text-color);
  }
`;
