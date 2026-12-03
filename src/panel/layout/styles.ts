// Grid and overlay styles for the three-column shell and phone navigation.

import { css, unsafeCSS } from "lit";
import { MINI_PLAYER_HEIGHT_PX, PLAYER_BAR_HEIGHT_PX } from "../player-bar/logic.ts";
import { CARD_BG, TAB_TINT_PCT, focusRingRule, iconButtonStyles, menuStyles } from "../../components/styles.ts";

/*
 * Column widths (px): clamp(min, share of the card width, max). Wide from 1200 px card width,
 * tablet from 720 px (src/panel/layout/mode.ts). The tablet keeps all three columns, the
 * navigation and the queue are narrower so the middle stays usable (search and library need
 * about 320 px; at 720 px it gets 328 px).
 */
export const NAV_WIDE = { min: 200, share: 16, max: 248 } as const;
export const QUEUE_WIDE = { min: 300, share: 25, max: 360 } as const;
export const NAV_TABLET = { min: 152, share: 17, max: 184 } as const;
export const QUEUE_TABLET = { min: 240, share: 26, max: 300 } as const;

/** Height of the player bar row (the bar's own height, PLAYER_BAR_HEIGHT_PX = 88). */
export const PLAYER_BAR_MIN_HEIGHT_PX = PLAYER_BAR_HEIGHT_PX;
/** Height of the phone navigation bar at the bottom (1 px divider included). */
export const NAV_BAR_HEIGHT_PX = 56;
/** Height of the mini player (variant "mini" of <massha-player-bar>; set by the bar). */
export { MINI_PLAYER_HEIGHT_PX };
/** Height of the home link row (phone) and of the link itself (touch target). */
const HOME_HEIGHT_PX = 48;
/** Width of the speaker panel (wide, tablet); on the phone it is a sheet over the full width. */
const SPEAKERS_WIDTH_PX = 420;
/** Duration of the slide-up of the full-card player (none with prefers-reduced-motion). */
const FULLSCREEN_IN_MS = 240;

const px = (n: number) => unsafeCSS(`${n}px`);
const clampOf = (c: { min: number; share: number; max: number }) => unsafeCSS(`clamp(${c.min}px, ${c.share}%, ${c.max}px)`);

export const layoutStyles = [
  iconButtonStyles,
  menuStyles,
  css`
    :host {
      display: block;
      position: relative;
      /* Own stacking context: overlay and sheet stay below the card's play menu and hint. */
      isolation: isolate;
      height: 100%;
      min-height: 0;
      color: var(--primary-text-color);
      --massha-gutter: 16px;
      --massha-nav-width: ${clampOf(NAV_WIDE)};
      --massha-queue-width: ${clampOf(QUEUE_WIDE)};
    }
    :host([mode="tablet"]) {
      --massha-nav-width: ${clampOf(NAV_TABLET)};
      --massha-queue-width: ${clampOf(QUEUE_TABLET)};
    }
    :host([mode="phone"]) {
      --massha-gutter: 12px;
    }
    [hidden] {
      display: none !important;
    }
    .shell {
      position: relative;
      display: grid;
      height: 100%;
      min-height: 0;
      grid-template-columns: var(--massha-nav-width) minmax(0, 1fr) var(--massha-queue-width);
      grid-template-rows: minmax(0, 1fr) auto;
      grid-template-areas:
        "side content queue"
        "bar bar bar";
    }
    .shell[nav-folded] {
      --massha-nav-width: 46px;
    }
    .shell[queue-folded] {
      --massha-queue-width: 46px;
    }
    :host([mode="phone"]) .shell {
      grid-template-columns: minmax(0, 1fr);
      grid-template-rows: auto minmax(0, 1fr) auto auto;
      grid-template-areas:
        "top"
        "content"
        "bar"
        "nav";
    }

    /* ---------------- home link ---------------- */
    .top {
      grid-area: top;
      display: flex;
      align-items: center;
      min-width: 0;
      padding: 4px 8px 0 4px;
    }
    .home {
      position: relative;
      display: inline-flex;
      align-items: center;
      gap: 2px;
      min-width: 0;
      max-width: 100%;
      min-height: ${px(HOME_HEIGHT_PX)};
      box-sizing: border-box;
      padding: 0 14px 0 6px;
      border-radius: ${px(HOME_HEIGHT_PX / 2)};
      color: var(--primary-text-color);
      font-size: 0.9375rem;
      font-weight: 500;
      line-height: 1.2;
      text-decoration: none;
      outline: none;
      --mdc-icon-size: 24px;
      -webkit-tap-highlight-color: transparent;
    }
    .home ha-icon {
      flex: none;
      display: flex;
      color: var(--secondary-text-color);
    }
    /* One line, then an ellipsis (a narrow tablet column, a long home_title); the full text stays
       the link's name and its tooltip (title). */
    .home .home-title {
      min-width: 0;
      padding: 4px 0;
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
    }
    .home:hover {
      background: color-mix(in srgb, var(--primary-text-color) 8%, transparent);
    }
    .home:active {
      background: color-mix(in srgb, var(--primary-text-color) 14%, transparent);
    }
    .home:focus-visible {
      ${focusRingRule}
    }

    /* ---------------- side column: home link and navigation (wide, tablet) ---------------- */
    .side {
      grid-area: side;
      position: relative;
      z-index: 1;
      display: flex;
      flex-direction: column;
      min-width: 0;
      min-height: 0;
      border-inline-end: 1px solid var(--divider-color);
    }
    .side .nav {
      flex: 1 1 0;
      min-height: 0;
      overflow-y: auto;
      overscroll-behavior: contain;
    }
    .nav-head {
      flex: none;
      display: flex;
      align-items: center;
      justify-content: flex-start;
      box-sizing: border-box;
      min-height: 56px;
      gap: 2px;
      padding: 4px;
    }
    .nav-head .brand {
      color: var(--primary-text-color);
      font-size: 0.875rem;
      font-weight: 600;
      line-height: 1.2;
    }
    .side .home-row {
      flex: none;
      display: flex;
      align-items: center;
      padding: 4px;
      border-block-start: 1px solid var(--divider-color);
    }
    .side .home {
      gap: 8px;
    }
    .shell[nav-folded] .home-row {
      justify-content: center;
      padding-inline: 2px;
    }
    .shell[nav-folded] .nav-head {
      flex-direction: column;
      justify-content: center;
      padding: 8px 0;
    }
    .shell[nav-folded] .home {
      justify-content: center;
      margin: 0;
      padding: 0;
      width: 40px;
      min-height: 40px;
    }
    .shell[nav-folded] .brand,
    .shell[nav-folded] .home-title,
    .shell[nav-folded] .label {
      display: none;
    }
    .shell[nav-folded] .nav-list {
      padding-inline: 2px;
    }
    .shell[nav-folded] .ind {
      justify-content: center;
      padding: 0;
      gap: 0;
    }
    /* Narrow column: little room at the end, so "Home Assistant" fits from 152 px. */
    :host([mode="tablet"]) .home {
      padding-inline-end: 4px;
    }
    .nav-list {
      display: flex;
      flex-direction: column;
      gap: 4px;
      margin: 0;
      padding: 12px;
      list-style: none;
    }
    :host([mode="tablet"]) .nav-list {
      padding: 12px 8px;
    }
    .nav-item {
      position: relative;
      display: flex;
      align-items: center;
      width: 100%;
      height: 48px;
      padding: 0;
      margin: 0;
      border: none;
      background: transparent;
      color: var(--secondary-text-color);
      font: inherit;
      font-size: 0.9375rem;
      line-height: 1.2;
      text-align: start;
      cursor: pointer;
      outline: none;
      --mdc-icon-size: 22px;
      -webkit-tap-highlight-color: transparent;
    }
    /* The active navigation pill sits behind the icon and label. */
    .ind {
      position: relative;
      display: flex;
      align-items: center;
      gap: 14px;
      width: 100%;
      height: 40px;
      padding: 0 16px;
      box-sizing: border-box;
      min-width: 0;
    }
    :host([mode="tablet"]) .ind {
      gap: 10px;
      padding: 0 12px;
    }
    .ind::before {
      content: "";
      position: absolute;
      inset: 0;
      border-radius: 20px;
      background: transparent;
      transition: background-color 150ms ease;
    }
    .ind ha-icon,
    .ind .label {
      position: relative;
    }
    .ind ha-icon {
      flex: none;
      display: flex;
    }
    .label {
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .nav-item:hover,
    .nav-item[aria-current="page"] {
      color: var(--primary-text-color);
    }
    .nav-item:hover .ind::before {
      background: color-mix(in srgb, var(--primary-text-color) 8%, transparent);
    }
    .nav-item:active .ind::before {
      background: color-mix(in srgb, var(--primary-text-color) 14%, transparent);
    }
    .nav-item:focus-visible .ind::before {
      ${focusRingRule}
    }
    .nav-item[aria-current="page"] ha-icon {
      color: var(--primary-color);
    }
    .nav-item[aria-current="page"] .ind::before {
      background: color-mix(in srgb, var(--primary-color) ${unsafeCSS(TAB_TINT_PCT)}%, transparent);
    }
    .nav-item[aria-current="page"]:hover .ind::before {
      background: color-mix(in srgb, var(--primary-color) ${unsafeCSS(TAB_TINT_PCT + 6)}%, transparent);
    }

    /* ---------------- navigation bar at the bottom (phone) ---------------- */
    .navbar {
      grid-area: nav;
      position: relative;
      z-index: 1;
      height: ${px(NAV_BAR_HEIGHT_PX)};
      box-sizing: border-box;
      /* Clear of the rounded corners, but at most 12 px so labels fit at 320 px. */
      padding: 0 clamp(8px, calc(var(--ha-card-border-radius, 12px) / 2), 12px);
      border-top: 1px solid var(--divider-color);
    }
    .navbar .nav-list {
      flex-direction: row;
      gap: 0;
      height: 100%;
      padding: 0;
    }
    .navbar .nav-list > li {
      flex: 1 1 0;
      min-width: 0;
      display: flex;
    }
    .navbar .nav-item {
      justify-content: center;
      height: 100%;
      font-size: 0.75rem;
    }
    /* Narrow: icon above the label, the pill sits behind the icon. */
    .navbar .ind {
      flex-direction: column;
      gap: 5px;
      width: auto;
      max-width: 100%;
      height: auto;
      padding: 0;
    }
    .navbar .ind::before {
      inset: auto;
      top: -3px;
      left: 50%;
      width: 56px;
      height: 28px;
      margin-left: -28px;
      border-radius: 14px;
    }
    /* From 560 px: icon and label in a row, the pill behind both. */
    @container (min-width: 560px) {
      .navbar .nav-item {
        font-size: 0.875rem;
      }
      .navbar .ind {
        flex-direction: row;
        gap: 8px;
        height: 40px;
        padding: 0 18px;
      }
      .navbar .ind::before {
        top: 0;
        left: 0;
        width: 100%;
        height: 100%;
        margin-left: 0;
        border-radius: 20px;
      }
    }

    /* "More" (phone): tinted like the active entry while the shown view is behind it. */
    .nav-item.more-btn[current] {
      color: var(--primary-text-color);
    }
    .nav-item.more-btn[current] ha-icon {
      color: var(--primary-color);
    }
    .nav-item.more-btn[current] .ind::before {
      background: color-mix(in srgb, var(--primary-color) ${unsafeCSS(TAB_TINT_PCT)}%, transparent);
    }

    /* ---------------- "More" sheet (phone) ---------------- */
    .more-scrim {
      grid-row: 1 / -1;
      grid-column: 1 / -1;
      z-index: 4;
      background: color-mix(in srgb, var(--primary-background-color) 70%, transparent);
    }
    .more {
      grid-row: 1 / -1;
      grid-column: 1 / -1;
      align-self: end;
      z-index: 5;
      display: flex;
      flex-direction: column;
      max-height: calc(100% - 24px);
      overflow: hidden;
      border-bottom: none;
      border-bottom-left-radius: 0;
      border-bottom-right-radius: 0;
    }
    .more-list {
      flex: 1 1 auto;
      min-height: 0;
      margin: 0;
      padding: 0 0 8px;
      list-style: none;
      overflow-y: auto;
    }
    .more-item {
      min-height: 52px;
      padding: 0 var(--massha-gutter, 12px);
      font-size: 1rem;
      --mdc-icon-size: 22px;
    }
    .more-item ha-icon {
      display: flex;
      color: var(--secondary-text-color);
    }
    .more-item[aria-current="page"] {
      font-weight: 500;
    }
    .more-item[aria-current="page"] ha-icon {
      color: var(--primary-color);
    }

    /* ---------------- content ---------------- */
    .content {
      grid-area: content;
      position: relative;
      z-index: 0;
      min-width: 0;
      min-height: 0;
      overflow-y: auto;
      overscroll-behavior: contain;
      /* Focused only programmatically, when a view without a focus target is shown. */
      outline: none;
    }

    /* ---------------- queue column (wide, tablet) ---------------- */
    .queue {
      grid-area: queue;
      position: relative;
      z-index: 0;
      display: flex;
      flex-direction: column;
      min-width: 0;
      min-height: 0;
      border-inline-start: 1px solid var(--divider-color);
    }
    .queue > .column-toggle {
      position: absolute;
      z-index: 1;
      inset-inline-start: 2px;
      top: 8px;
    }
    massha-queue {
      --massha-queue-header-start: 46px;
      flex: 1 1 0;
      min-height: 0;
    }

    /* ---------------- player bar / mini player ---------------- */
    .bar {
      grid-area: bar;
      position: relative;
      z-index: 1;
      display: block;
      min-width: 0;
      min-height: ${px(PLAYER_BAR_MIN_HEIGHT_PX)};
      border-top: 1px solid var(--divider-color);
    }
    :host([mode="phone"]) .bar {
      min-height: 0;
    }

    /* ---------------- full-card player (overlay over everything of the layout) ---------------- */
    .full {
      position: absolute;
      inset: 0;
      z-index: 3;
      display: flex;
      flex-direction: column;
      min-height: 0;
      background: ${CARD_BG};
      outline: none;
      animation: full-in ${unsafeCSS(FULLSCREEN_IN_MS)}ms cubic-bezier(0.2, 0, 0, 1);
    }
    .full > * {
      flex: 1 1 0;
      min-width: 0;
      min-height: 0;
      height: 100%;
    }
    @keyframes full-in {
      from {
        transform: translateY(100%);
      }
    }

    /* ---------------- speakers: panel (wide, tablet) or sheet (phone) ---------------- */
    .speakers-scrim {
      grid-row: 1 / -1;
      grid-column: 1 / -1;
      z-index: 4;
      background: transparent;
    }
    :host([mode="phone"]) .speakers-scrim {
      background: color-mix(in srgb, var(--primary-background-color) 70%, transparent);
    }
    /* Wide and tablet: bottom inline-end, just above the player bar (grid row 1 = the columns). */
    .speakers {
      grid-row: 1;
      grid-column: 1 / -1;
      align-self: end;
      justify-self: end;
      z-index: 5;
      display: flex;
      flex-direction: column;
      width: min(${px(SPEAKERS_WIDTH_PX)}, calc(100% - 24px));
      max-height: calc(100% - 16px);
      margin-block-end: 8px;
      margin-inline-end: 12px;
      overflow: hidden;
    }
    /* Phone: a bottom sheet over the full width, also over mini player and navigation. */
    :host([mode="phone"]) .speakers {
      grid-row: 1 / -1;
      justify-self: stretch;
      width: auto;
      max-height: calc(100% - 24px);
      margin: 0;
      border-bottom: none;
      border-bottom-left-radius: 0;
      border-bottom-right-radius: 0;
    }
    .panel-head {
      flex: none;
      display: flex;
      align-items: center;
      gap: 8px;
      min-height: 56px;
      padding: 8px 8px 4px var(--massha-gutter, 16px);
      box-sizing: border-box;
    }
    .panel-title {
      flex: 1 1 auto;
      min-width: 0;
      margin: 0;
      font-size: 1.125rem;
      font-weight: 500;
      line-height: 1.3;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      outline: none;
    }
    /* The sheet takes the height of its content up to its max-height, then scrolls. */
    .sheet-body {
      flex: 1 1 auto;
      min-height: 0;
      overflow-y: auto;
      overscroll-behavior: contain;
      padding-bottom: 4px;
    }
    .close {
      --mdc-icon-size: 22px;
    }

    @media (prefers-reduced-motion: reduce) {
      .ind::before {
        transition: none;
      }
      .full {
        animation: none;
      }
    }
  `,
];
