// Shared styles for transport, seek, volume and speaker controls.

import { css } from "lit";
import { RAIL, focusRingRule } from "../../components/styles.ts";

export const transportStyles = css`
  /* Skip icons follow the reading order of the transport; the play symbol is unchanged. */
  :is(.previous, .next) ha-icon:dir(rtl) {
    transform: scaleX(-1);
  }
  .icon-btn.active {
    color: var(--primary-color);
  }
  .fav.done {
    color: var(--primary-color);
    cursor: default;
  }
  .fav.done:hover,
  .fav.done:active {
    background: transparent;
  }

  /* Seek bar: elapsed | slider (or plain bar without SEEK) | duration */
  .progress {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: center;
    gap: 8px;
    height: 40px;
  }
  .time {
    min-width: 2.5rem;
    color: var(--secondary-text-color);
    font-size: 0.75rem;
    line-height: 1.2;
    font-variant-numeric: tabular-nums;
  }
  .time.elapsed {
    text-align: end;
  }
  .bar-track {
    position: relative;
    height: 4px;
    margin: 18px 0;
    border-radius: 4px;
    background: ${RAIL};
    overflow: hidden;
  }
  .bar-fill {
    height: 100%;
    background: var(--primary-color);
  }

  /* Speaker button: icon, name, chevron; opens the speakers sheet. */
  .speaker {
    flex: 0 1 auto;
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 40px;
    min-height: 40px;
    margin: 0;
    padding: 0 6px 0 12px;
    border: none;
    border-radius: 20px;
    background: transparent;
    color: var(--primary-text-color);
    font: inherit;
    font-size: 0.875rem;
    cursor: pointer;
    --mdc-icon-size: 20px;
    -webkit-tap-highlight-color: transparent;
  }
  .speaker.icon-only {
    justify-content: center;
    width: 40px;
    padding: 0;
    --mdc-icon-size: 22px;
  }
  .speaker:hover,
  .speaker[aria-expanded="true"] {
    background: color-mix(in srgb, var(--primary-text-color) 8%, transparent);
  }
  .speaker:active {
    background: color-mix(in srgb, var(--primary-text-color) 14%, transparent);
  }
  .speaker:focus-visible {
    ${focusRingRule}
  }
  .speaker .lead {
    flex: none;
    display: flex;
    color: var(--secondary-text-color);
  }
  .speaker.playing .lead {
    color: var(--primary-color);
  }
  /* An unavailable speaker: the icon says so; the name stays readable (the button works). */
  .speaker.unavailable .lead {
    color: var(--disabled-text-color);
  }
  .pname {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .chevron {
    flex: none;
    display: flex;
    color: var(--secondary-text-color);
    transition: transform 150ms ease;
  }
  .speaker[aria-expanded="true"] .chevron {
    transform: rotate(180deg);
  }

  @media (prefers-reduced-motion: reduce) {
    .chevron {
      transition: none;
    }
  }
`;
