// Layout and control styles for the speakers view.

import { css } from "lit";
import { ACCENT_TINT, ACCENT_TINT_HOVER, PRESSED_RING, SURFACE, focusRingInsetRule, focusRingRule } from "../../components/styles.ts";

export const speakersStyles = css`
  :host {
    display: block;
    container: speakers / inline-size;
  }
  .list {
    display: flex;
    flex-direction: column;
    gap: 2px;
    margin: 0;
    /* Icons line up with the header at --massha-gutter: 4 px here + the row padding. */
    padding: 8px 4px 12px;
    list-style: none;
  }
  .row {
    position: relative;
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    grid-template-areas:
      "main actions"
      "volume volume";
    align-items: center;
    column-gap: 4px;
    padding: 2px 4px 2px 0;
    border-radius: 12px;
  }
  /* A light tint only: status and volume (secondary text) keep ≥ 4.5:1 in the HA default
     themes; the accent bar, the tinted icon and the weight mark the row as well. */
  .row.selected {
    background: color-mix(in srgb, var(--primary-color) 5%, transparent);
  }
  .row.selected::before {
    content: "";
    position: absolute;
    inset-inline-start: 0;
    top: 14px;
    width: 3px;
    height: 28px;
    border-start-end-radius: 3px;
    border-end-end-radius: 3px;
    background: var(--primary-color);
  }

  /* Row main area: icon + texts, tap selects the player. */
  .select {
    grid-area: main;
    display: flex;
    align-items: center;
    gap: 12px;
    min-width: 0;
    min-height: 52px;
    padding: 4px 4px 4px calc(var(--massha-gutter, 12px) - 4px);
    margin: 0;
    border: none;
    border-radius: 10px;
    background: transparent;
    color: inherit;
    font: inherit;
    text-align: start;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }
  .select:hover {
    background: color-mix(in srgb, var(--primary-text-color) 4%, transparent);
  }
  .select:active {
    background: color-mix(in srgb, var(--primary-text-color) 10%, transparent);
  }
  .select:focus-visible {
    ${focusRingInsetRule}
  }
  .select[disabled] {
    cursor: default;
    background: transparent;
  }
  .icon {
    flex: none;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 40px;
    height: 40px;
    border-radius: 50%;
    background: ${SURFACE};
    color: var(--secondary-text-color);
    --mdc-icon-size: 22px;
  }
  .row.selected .icon {
    color: var(--primary-color);
    background: color-mix(in srgb, var(--primary-color) 14%, transparent);
  }
  .text {
    display: flex;
    flex-direction: column;
    gap: 1px;
    min-width: 0;
  }
  .name-line {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }
  .name,
  .status {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  /* Notes (members, group summary, hint) may wrap to two lines. */
  .note span {
    display: -webkit-box;
    overflow: hidden;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
  }
  .name {
    color: var(--primary-text-color);
    font-size: 1rem;
    line-height: 1.3;
  }
  .row.selected .name {
    font-weight: 500;
  }
  /* Outlined on the card (no surface below the small secondary text). */
  .badge {
    flex: none;
    padding: 0 6px;
    border: 1px solid currentColor;
    border-radius: 8px;
    color: var(--secondary-text-color);
    font-size: 0.75rem;
    line-height: 1.4;
  }
  .notes {
    display: flex;
    flex-direction: column;
    gap: 1px;
    min-width: 0;
  }
  .status,
  .note {
    color: var(--secondary-text-color);
    font-size: 0.8125rem;
    line-height: 1.35;
  }
  .note {
    display: flex;
    align-items: flex-start;
    gap: 4px;
    min-width: 0;
    --mdc-icon-size: 14px;
  }
  .note ha-icon {
    flex: none;
    margin-top: 2px;
  }
  .row.unavailable .icon,
  .row.unavailable .name,
  .row.unavailable .status,
  .row.unavailable .note,
  .row.unavailable .badge {
    color: var(--disabled-text-color);
  }
  .row.unavailable .icon {
    background: color-mix(in srgb, var(--disabled-text-color) 12%, transparent);
  }

  /* Actions: icon buttons (labels from 560 px container width). */
  .actions {
    grid-area: actions;
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 2px;
  }
  .act {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    flex: none;
    min-width: 40px;
    height: 40px;
    padding: 0;
    margin: 0;
    border: none;
    border-radius: 20px;
    background: transparent;
    color: var(--secondary-text-color);
    font: inherit;
    font-size: 0.8125rem;
    cursor: pointer;
    --mdc-icon-size: 22px;
    -webkit-tap-highlight-color: transparent;
  }
  .act:hover {
    color: var(--primary-text-color);
    background: color-mix(in srgb, var(--primary-text-color) 8%, transparent);
  }
  .act:active {
    background: color-mix(in srgb, var(--primary-text-color) 14%, transparent);
  }
  .act:focus-visible {
    ${focusRingRule}
  }
  /* Pressed: the ring of a pressed chip, accent icon (its shape changes too). As an icon
     button the round button stays untinted: a tint behind the accent icon would lower its
     contrast (HA light 2.63 -> 1.61). With its label (wide) it is tinted like a pressed chip, the
     label keeps the text color. */
  .act[aria-pressed="true"] {
    color: var(--primary-text-color);
    box-shadow: ${PRESSED_RING};
  }
  .act[aria-pressed="true"]:focus-visible {
    box-shadow:
      ${PRESSED_RING},
      0 0 0 2px var(--primary-text-color);
  }
  .act[aria-pressed="true"] ha-icon {
    color: var(--primary-color);
  }
  /* Mute pressed: the crossed-out icon says it; no tint on the round volume button. */
  .act.mute[aria-pressed="true"] {
    background: transparent;
    box-shadow: none;
    color: var(--primary-text-color);
  }
  .act.mute[aria-pressed="true"] ha-icon {
    color: inherit;
  }
  .act[aria-disabled="true"] {
    color: var(--disabled-text-color);
    background: transparent;
    cursor: progress;
  }
  .act .label {
    display: none;
    white-space: nowrap;
  }

  /* Volume: mute under the icon, slider under the texts. */
  .volume {
    grid-area: volume;
    display: flex;
    align-items: center;
    gap: 12px;
    min-width: 0;
    padding: 0 4px 4px calc(var(--massha-gutter, 12px) - 4px);
  }
  .volume .act {
    width: 40px;
  }
  .volume .spacer {
    flex: none;
    width: 40px;
  }
  .volume massha-slider {
    flex: 1 1 auto;
    min-width: 0;
  }
  .volume .value {
    flex: none;
    min-width: 4.5ch;
    color: var(--secondary-text-color);
    font-size: 0.8125rem;
    font-variant-numeric: tabular-nums;
    text-align: end;
  }

  @container speakers (min-width: 560px) {
    .list {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(120px, 180px) auto;
    }
    .row {
      grid-column: 1 / -1;
      grid-template-columns: subgrid;
      grid-template-areas: "main volume actions";
      column-gap: 12px;
    }
    .volume {
      gap: 4px;
      padding: 0;
    }
    .volume .spacer {
      display: none;
    }
    .act.labeled {
      padding: 0 12px 0 8px;
    }
    .act.labeled .label {
      display: inline;
    }
    .act.labeled[aria-pressed="true"] {
      background: ${ACCENT_TINT};
    }
    .act.labeled[aria-pressed="true"]:hover {
      background: ${ACCENT_TINT_HOVER};
    }
  }
`;
