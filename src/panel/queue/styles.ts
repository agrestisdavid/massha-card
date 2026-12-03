// Queue layout, virtualized rows and confirmation states.

import { css, unsafeCSS } from "lit";
import { focusRingInsetRule, focusRingRule } from "../../components/styles.ts";
import { ROW_HEIGHT_PX } from "./model.ts";

export const queueStyles = css`
  :host {
    display: block;
    height: 100%;
    min-height: 0;
    color: var(--primary-text-color);
  }
  .wrap {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    box-sizing: border-box;
  }

  /* Head: title, count, clear */
  .head {
    flex: none;
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 56px;
    padding: 8px 8px 4px;
    padding-inline-start: var(--massha-queue-header-start, var(--massha-gutter, 16px));
    box-sizing: border-box;
  }
  .head h2 {
    flex: 1 1 auto;
    min-width: 0;
    margin: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 1.125rem;
    font-weight: 500;
    line-height: 1.3;
    outline: none;
  }
  .head .count {
    flex: none;
    color: var(--secondary-text-color);
    font-size: 0.8125rem;
    font-variant-numeric: tabular-nums;
  }
  .clear[aria-disabled="true"] {
    color: var(--disabled-text-color);
    background: transparent;
    cursor: default;
  }
  /* Second tap confirms (as in "Now playing"): error color for border and fill only. */
  .clear.confirm {
    flex: none;
    display: inline-flex;
    align-items: center;
    min-height: 40px;
    padding: 0 14px;
    margin: 0;
    border: 1px solid var(--error-color);
    border-radius: 20px;
    background: color-mix(in srgb, var(--error-color) 10%, transparent);
    color: var(--primary-text-color);
    font: inherit;
    font-size: 0.875rem;
    font-weight: 500;
    cursor: pointer;
  }
  .clear.confirm:focus-visible {
    ${focusRingRule}
  }

  /* Section labels ("Now playing", "Up next") */
  .label {
    margin: 0;
    padding: 8px var(--massha-gutter, 16px) 4px;
    color: var(--secondary-text-color);
    font-size: 0.8125rem;
    font-weight: 500;
    line-height: 1.3;
  }

  /* Now playing */
  .now {
    flex: none;
    border-bottom: 1px solid var(--divider-color);
    padding-bottom: 12px;
  }
  .now-row {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 0 var(--massha-gutter, 16px);
    --massha-cover-size: 56px;
    --massha-cover-radius: 8px;
  }
  .titles {
    flex: 1 1 auto;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .name,
  .sub {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .name {
    color: var(--primary-text-color);
    font-size: 1rem;
    line-height: 1.3;
  }
  .now .name {
    font-weight: 500;
  }
  .sub {
    color: var(--secondary-text-color);
    font-size: 0.875rem;
    line-height: 1.3;
  }

  /* Scrolling part */
  .scroll {
    flex: 1 1 0;
    min-height: 0;
    position: relative;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding-bottom: 12px;
    box-sizing: border-box;
  }
  .scroll:focus-visible {
    ${focusRingInsetRule}
  }

  /* Basic mode: up next, count, note */
  .next-row {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: ${unsafeCSS(ROW_HEIGHT_PX)}px;
    padding: 0 var(--massha-gutter, 16px);
    --massha-cover-size: 40px;
    --massha-cover-radius: 6px;
  }
  .queue-count {
    margin: 4px 0 0;
    padding: 0 var(--massha-gutter, 16px);
    color: var(--secondary-text-color);
    font-size: 0.875rem;
    line-height: 1.4;
  }
  .note {
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 16px var(--massha-gutter, 16px) 0;
    color: var(--secondary-text-color);
    font-size: 0.8125rem;
    line-height: 1.4;
    --mdc-icon-size: 18px;
  }
  .note > ha-icon {
    flex: none;
    display: flex;
  }
  .note > span {
    flex: 1 1 auto;
    min-width: 0;
  }
  .note .icon-btn {
    --mdc-icon-size: 18px;
  }

  /* Full mode: "played before", list, load more */
  .earlier-toggle {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    min-height: 44px;
    margin: 4px 0 0;
    padding: 0 var(--massha-gutter, 16px);
    box-sizing: border-box;
    border: none;
    background: transparent;
    color: var(--secondary-text-color);
    font: inherit;
    font-size: 0.875rem;
    text-align: start;
    cursor: pointer;
    --mdc-icon-size: 20px;
    -webkit-tap-highlight-color: transparent;
  }
  .earlier-toggle:hover {
    background: color-mix(in srgb, var(--primary-text-color) 4%, transparent);
  }
  .earlier-toggle:focus-visible {
    ${focusRingInsetRule}
  }
  .earlier-toggle ha-icon {
    display: flex;
  }
  .earlier-toggle[aria-expanded="false"] ha-icon:dir(rtl) {
    transform: scaleX(-1);
  }
  .list {
    position: relative;
    margin: 0;
    padding: 0;
  }
  .row {
    position: absolute;
    left: 0;
    right: 0;
    height: ${unsafeCSS(ROW_HEIGHT_PX)}px;
    box-sizing: border-box;
  }
  .row-body {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    height: 100%;
    margin: 0;
    padding: 0 12px 0 calc(var(--massha-gutter, 16px) - 8px);
    box-sizing: border-box;
    border: none;
    background: transparent;
    color: inherit;
    font: inherit;
    text-align: start;
    --massha-cover-size: 40px;
    --massha-cover-radius: 6px;
  }
  button.row-body {
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }
  button.row-body:hover {
    background: color-mix(in srgb, var(--primary-text-color) 4%, transparent);
  }
  button.row-body:active {
    background: color-mix(in srgb, var(--primary-text-color) 10%, transparent);
  }
  button.row-body:focus-visible {
    ${focusRingInsetRule}
  }
  button.row-body[aria-disabled="true"] {
    cursor: default;
  }
  button.row-body[aria-disabled="true"]:hover,
  button.row-body[aria-disabled="true"]:active {
    background: transparent;
  }
  button.row-body.busy {
    cursor: progress;
  }
  .pos {
    flex: none;
    display: flex;
    align-items: center;
    justify-content: flex-end;
    width: 2rem;
    color: var(--secondary-text-color);
    font-size: 0.8125rem;
    font-variant-numeric: tabular-nums;
    --mdc-icon-size: 18px;
  }
  .dur {
    flex: none;
    color: var(--secondary-text-color);
    font-size: 0.75rem;
    font-variant-numeric: tabular-nums;
  }
  .row .name {
    font-size: 0.9375rem;
  }
  .row .sub {
    font-size: 0.8125rem;
  }
  /* Current row, as the selected speaker row: a light tint (preserves secondary text contrast), an accent bar, the accent icon and the weight (text never in the accent). */
  .row.current .row-body {
    position: relative;
    background: color-mix(in srgb, var(--primary-color) 5%, transparent);
  }
  .row.current .row-body::before {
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
  .row.current button.row-body:hover,
  .row.current button.row-body:active {
    background: color-mix(in srgb, var(--primary-color) 5%, transparent);
  }
  .row.current .pos ha-icon {
    color: var(--primary-color);
  }
  .row.current .name {
    font-weight: 500;
  }
  .row.played .name {
    color: var(--secondary-text-color);
  }
  .list-end {
    display: flex;
    justify-content: center;
    padding: 12px var(--massha-gutter, 16px) 0;
  }
  .list-start {
    display: flex;
    justify-content: center;
    padding: 4px var(--massha-gutter, 16px) 8px;
  }

  /* States */
  .placeholder {
    flex: 1 1 auto;
  }
  .skeleton {
    padding: 4px calc(var(--massha-gutter, 16px) - 8px);
    --sk-cover: 40px;
  }
  .skeleton .sk-row {
    min-height: ${unsafeCSS(ROW_HEIGHT_PX)}px;
  }
`;
