// Layout and control styles for the search view.

import { css } from "lit";
import {
  ACCENT_TINT,
  CARD_BG,
  chipStyles,
  fieldStyles,
  focusRingRule,
  groupHeadingActions,
  iconButtonStyles,
  placeholderStyles,
  skeletonStyles,
  textButtonStyles,
  visuallyHidden,
} from "../../components/styles.ts";

const tabStyles = css`
  :host {
    display: block;
    position: relative;
    container: massha-search / inline-size;
    --massha-search-pad: var(--massha-gutter, 12px);
    --massha-search-surface: ${CARD_BG};
  }

  /* ---------------- sticky top: field, chips, progress ---------------- */

  .top {
    position: sticky;
    top: 0;
    z-index: 2;
    padding: var(--massha-search-pad) var(--massha-search-pad) 2px;
    background: var(--massha-search-surface);
  }

  .filters {
    display: flex;
    align-items: center;
    margin: 2px calc(-1 * var(--massha-search-pad)) 0;
  }
  .chips {
    flex: 1 1 auto;
    --massha-chip-row-pad: var(--massha-search-pad);
    --massha-chip-row-surface: var(--massha-search-surface);
  }

  /* "Library only" switch. Off: outlined track and a small knob in the secondary text
     color. On: the track tinted like a pressed chip with an accent outline, a larger knob in the
     text color on the right. State = position + size + color, not the tint alone. */
  .lib {
    flex: none;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    height: 40px;
    margin: 0;
    padding: 0 var(--massha-search-pad) 0 10px;
    border: none;
    border-radius: 20px;
    background: transparent;
    color: var(--secondary-text-color);
    font: inherit;
    font-size: 0.875rem;
    white-space: nowrap;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }
  .lib:hover {
    color: var(--primary-text-color);
  }
  .lib:focus-visible {
    outline: none;
  }
  .lib:focus-visible .switch {
    ${focusRingRule}
  }
  .lib[aria-checked="true"] {
    color: var(--primary-text-color);
  }
  .switch {
    position: relative;
    flex: none;
    box-sizing: border-box;
    width: 34px;
    height: 20px;
    border: 2px solid var(--secondary-text-color);
    border-radius: 10px;
    background: transparent;
    transition: background-color 0.15s ease;
  }
  .knob {
    position: absolute;
    top: 50%;
    inset-inline-start: 3px;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--secondary-text-color);
    transform: translateY(-50%);
    transition:
      transform 0.15s ease,
      width 0.15s ease,
      height 0.15s ease;
  }
  .lib[aria-checked="true"] .switch {
    border-color: var(--primary-color);
    background: ${ACCENT_TINT};
  }
  .lib[aria-checked="true"] .knob {
    width: 12px;
    height: 12px;
    background: var(--primary-text-color);
    transform: translate(13px, -50%);
  }
  .lib[aria-checked="true"] .knob:dir(rtl) {
    transform: translate(-13px, -50%);
  }

  /* Hairline under the sticky area while results scroll beneath it (no layout change). */
  .top::after {
    content: "";
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    height: 1px;
    background: var(--divider-color);
    opacity: 0;
    transition: opacity 0.15s ease;
    pointer-events: none;
  }
  :host([scrolled]) .top::after {
    opacity: 1;
  }

  /* Calm activity line on the lower edge of the sticky area; takes no layout space. */
  .progress {
    position: absolute;
    left: var(--massha-search-pad);
    right: var(--massha-search-pad);
    bottom: 0;
    z-index: 1;
    height: 2px;
    border-radius: 1px;
    overflow: hidden;
    opacity: 0;
    transition: opacity 0.2s ease;
    pointer-events: none;
  }
  .progress.active {
    opacity: 1;
  }
  .progress::before {
    content: "";
    position: absolute;
    top: 0;
    bottom: 0;
    left: 0;
    width: 32%;
    border-radius: 1px;
    background: var(--primary-color);
    transform: translateX(-100%);
  }
  .progress.active::before {
    animation: massha-search-progress 1.3s ease-in-out infinite;
  }
  @keyframes massha-search-progress {
    from {
      transform: translateX(-100%);
    }
    to {
      transform: translateX(320%);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .progress.active::before {
      animation: none;
      width: 100%;
      transform: none;
      opacity: 0.5;
    }
    .switch,
    .knob,
    .top::after {
      transition: none;
    }
  }

  /* ---------------- results ---------------- */

  .content {
    padding: 4px 4px var(--massha-search-pad);
  }
  /* Focused controls stop below the sticky area; rows do the same inside their shadow root. */
  .group-head,
  .show-all,
  .more-wrap,
  .text-btn,
  .banner {
    scroll-margin-top: var(--massha-scroll-margin-top, 0px);
  }
  .group + .group {
    margin-top: 6px;
  }
  .group-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    min-height: 40px;
    padding: 2px 0 0 calc(var(--massha-search-pad) - 4px);
  }
  ${groupHeadingActions}

  .more-wrap {
    display: flex;
    justify-content: center;
    padding: 8px 0 4px;
  }

  /* ---------------- states (shared placeholder look) ---------------- */

  .state {
    min-height: 0;
    justify-content: flex-start;
    padding: 28px 16px 16px;
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 8px;
    margin-top: 6px;
  }

  .recent {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    max-width: 100%;
    margin-top: 18px;
  }
  .recent-title {
    font-size: 0.8125rem;
  }
  .recent-chips {
    max-width: 100%;
    --massha-chip-row-pad: 0px;
  }
  .recent-chip .chip-pill {
    padding: 0 14px 0 10px;
    color: var(--primary-text-color);
    --mdc-icon-size: 16px;
  }
  .recent-chip ha-icon {
    flex: none;
    display: flex;
    color: var(--secondary-text-color);
  }
  .pill-text {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .banner {
    display: flex;
    align-items: center;
    gap: 10px;
    margin: 4px 4px 6px;
    padding: 0 4px 0 12px;
    border-radius: 12px;
    background: color-mix(in srgb, var(--error-color) 12%, transparent);
    color: var(--primary-text-color);
    font-size: 0.875rem;
    line-height: 1.35;
    --mdc-icon-size: 20px;
  }
  .banner ha-icon {
    flex: none;
    display: flex;
    color: var(--error-color);
  }
  .banner-text {
    flex: 1 1 auto;
    min-width: 0;
    padding: 8px 0;
    overflow-wrap: anywhere;
  }

  @container massha-search (min-width: 560px) {
    .content {
      padding-left: 8px;
      padding-right: 8px;
    }
  }
`;

export const searchStyles = [
  iconButtonStyles,
  chipStyles,
  fieldStyles,
  textButtonStyles,
  placeholderStyles,
  skeletonStyles,
  visuallyHidden,
  tabStyles,
];
