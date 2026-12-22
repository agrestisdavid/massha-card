// Layout and control styles for the library view.

import { css } from "lit";
import { ACCENT_TINT, ACCENT_TINT_HOVER, SURFACE, focusRingRule } from "../../components/styles.ts";

export const libraryStyles = css`
  :host {
    position: relative;
    display: block;
    height: 100%;
    container-type: inline-size;
    color: var(--primary-text-color);
  }
  [hidden] {
    display: none !important;
  }
  .root {
    position: relative;
    height: 100%;
  }
  .view {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
  }
  .scroll {
    position: relative;
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 0 4px 12px;
  }

  /* ---------- overview: chips and toolbar ---------- */
  .section-heading {
    margin: 0;
    padding: 16px var(--massha-gutter, 12px) 2px;
    font-size: 1.125rem;
    font-weight: 500;
    line-height: 1.3;
  }
  /* Folders: the heading shares its line with the refresh button. */
  .head {
    flex: none;
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    padding: 8px 0 0;
    padding-inline-end: 8px;
  }
  .head .section-heading {
    padding-block: 8px;
  }
  .top {
    flex: none;
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 6px 0 6px;
  }
  .chips {
    --massha-chip-row-pad: var(--massha-gutter, 12px);
  }
  .toolbar {
    position: relative;
    display: flex;
    align-items: center;
    gap: 2px;
    padding: 0 8px 0 var(--massha-gutter, 12px);
  }
  .filter {
    flex: 1 1 auto;
    min-width: 0;
    margin-right: 4px;
  }
  .icon-btn[aria-pressed="true"] {
    color: var(--primary-color);
  }
  .sort-wrap {
    position: relative;
    flex: none;
  }
  .sort-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    height: 40px;
    min-width: 40px;
    padding: 0 8px;
    margin: 0;
    border: none;
    border-radius: 20px;
    background: transparent;
    color: var(--secondary-text-color);
    font: inherit;
    font-size: 0.875rem;
    cursor: pointer;
    --mdc-icon-size: 22px;
    -webkit-tap-highlight-color: transparent;
  }
  .sort-btn .sort-text {
    display: none;
    white-space: nowrap;
  }
  .sort-btn:hover {
    background: color-mix(in srgb, var(--primary-text-color) 8%, transparent);
  }
  .sort-btn:focus-visible {
    ${focusRingRule}
  }
  @container (min-width: 560px) {
    .sort-btn {
      padding: 0 12px 0 10px;
    }
    .sort-btn .sort-text {
      display: inline;
    }
  }
  .scrim {
    position: absolute;
    inset: 0;
    z-index: 2;
  }
  /* Sort menu: fitted to the room below the toolbar (inline max-height), scrolls inside. */
  .menu {
    position: absolute;
    top: calc(100% + 4px);
    inset-inline-end: 0;
    z-index: 3;
    min-width: 13rem;
    max-height: calc(var(--massha-body-height, 26rem) - 6rem);
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 6px 0;
  }
  .menu-item {
    min-height: 44px;
    padding: 0 16px 0 12px;
    font-size: 0.9375rem;
    --mdc-icon-size: 20px;
  }
  .menu-item .check {
    flex: none;
    width: 20px;
    color: var(--primary-color);
  }
  /* Checked entry: accent check icon, the text keeps its color. */
  .menu-item[aria-checked="true"] {
    font-weight: 500;
  }

  /* ---------- lists ---------- */
  .list {
    display: flex;
    flex-direction: column;
    transition: opacity 120ms ease;
  }
  .list[aria-busy="true"] {
    opacity: 0.55;
  }
  .list.compact massha-media-row {
    --massha-cover-size: 40px;
  }
  .more-wrap {
    display: flex;
    justify-content: center;
    padding: 8px 0 4px;
  }
  .skeleton {
    display: flex;
    flex-direction: column;
  }
  .state {
    min-height: 10rem;
  }

  /* ---------- detail ---------- */
  .bar {
    flex: none;
    display: flex;
    align-items: center;
    min-height: 48px;
    padding: 4px 8px 0 calc(var(--massha-gutter, 12px) - 4px);
  }
  .bar .refresh {
    margin-inline-start: auto;
  }
  .title.folder-title {
    display: block;
    padding: 4px 8px 8px;
  }
  .back {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    max-width: 100%;
    height: 40px;
    padding: 0 14px 0 4px;
    margin: 0;
    border: none;
    border-radius: 20px;
    background: transparent;
    color: var(--primary-text-color);
    font: inherit;
    font-size: 0.9375rem;
    cursor: pointer;
    --mdc-icon-size: 22px;
    -webkit-tap-highlight-color: transparent;
  }
  .back ha-icon:dir(rtl) {
    transform: scaleX(-1);
  }
  .back span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--secondary-text-color);
  }
  .back:hover {
    background: color-mix(in srgb, var(--primary-text-color) 8%, transparent);
  }
  .back:active {
    background: color-mix(in srgb, var(--primary-text-color) 14%, transparent);
  }
  .back:focus-visible {
    ${focusRingRule}
  }
  .hero {
    display: flex;
    align-items: center;
    gap: 16px;
    padding: 4px 8px 12px calc(var(--massha-gutter, 12px) - 4px);
    --massha-cover-size: 104px;
    --massha-cover-radius: 8px;
  }
  .meta {
    flex: 1 1 auto;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .kind {
    color: var(--secondary-text-color);
    font-size: 0.75rem;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }
  .title {
    margin: 0;
    color: var(--primary-text-color);
    font-size: 1.25rem;
    font-weight: 500;
    line-height: 1.25;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
    overflow-wrap: anywhere;
  }
  .sub,
  .count {
    color: var(--secondary-text-color);
    font-size: 0.875rem;
    line-height: 1.35;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    margin-top: 10px;
  }
  .pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 40px;
    padding: 0 16px 0 12px;
    margin: 0;
    border: none;
    border-radius: 20px;
    background: ${SURFACE};
    color: var(--primary-text-color);
    font: inherit;
    font-size: 0.875rem;
    font-weight: 500;
    cursor: pointer;
    white-space: nowrap;
    --mdc-icon-size: 20px;
    -webkit-tap-highlight-color: transparent;
  }
  .pill:hover {
    background: color-mix(in srgb, var(--primary-text-color) 8%, ${SURFACE});
  }
  /* "Play": labelled, so tinted like a pressed chip instead of filled with the accent.
     The label keeps the text color, the icon carries the accent. */
  .pill.primary {
    background: ${ACCENT_TINT};
    color: var(--primary-text-color);
  }
  .pill.primary ha-icon {
    color: var(--primary-color);
  }
  .pill.primary:hover {
    background: ${ACCENT_TINT_HOVER};
  }
  .pill:active {
    filter: brightness(0.94);
  }
  .pill[disabled],
  .pill.primary[disabled] {
    background: ${SURFACE};
    color: var(--disabled-text-color);
    cursor: default;
    filter: none;
  }
  .pill[disabled] ha-icon {
    color: inherit;
  }
  .pill:focus-visible {
    ${focusRingRule}
  }
  /* Narrow cards: endless mix as a round icon button next to "Play". */
  @container (max-width: 479px) {
    .pill.radio {
      width: 40px;
      padding: 0;
      justify-content: center;
    }
    .pill.radio .label {
      display: none;
    }
  }
  .section-title {
    margin: 10px 8px 2px;
    color: var(--primary-text-color);
    font-size: 0.9375rem;
    font-weight: 500;
  }
  .note {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 0 8px 4px;
    color: var(--secondary-text-color);
    font-size: 0.8125rem;
    line-height: 1.4;
    --mdc-icon-size: 16px;
  }
  .note ha-icon {
    flex: none;
  }
  .list + .note {
    margin-top: 8px;
  }
  .quiet {
    padding: 8px 8px 16px;
    color: var(--secondary-text-color);
    font-size: 0.875rem;
  }
  @media (prefers-reduced-motion: reduce) {
    .list {
      transition: none;
    }
  }
  @container (min-width: 560px) {
    .hero {
      gap: 20px;
      padding: 4px 12px 16px calc(var(--massha-gutter, 12px) - 4px);
      --massha-cover-size: 144px;
    }
    .title {
      font-size: 1.5rem;
    }
  }
`;
