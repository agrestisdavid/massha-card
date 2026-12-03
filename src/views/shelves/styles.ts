// Responsive tiles, track columns and loading placeholders for media shelves.

import { css } from "lit";
import { focusRingRule } from "../../components/styles.ts";

export const shelfStyles = css`
  :host {
    display: block;
    height: 100%;
    --collection-pad: var(--massha-gutter, 16px);
  }
  .root {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    container: shelf / inline-size;
    --massha-tile-size: clamp(120px, 15cqi, 160px);
  }
  h2 {
    margin: 0;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--primary-text-color);
    font-size: 1.25rem;
    font-weight: 500;
    line-height: 1.3;
  }

  /* Shelves */
  .shelf {
    margin-top: 8px;
  }
  .shelf-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 4px;
    min-height: 40px;
    padding: 0 calc(var(--collection-pad) - 4px) 0 var(--collection-pad);
  }
  h3 {
    flex: 1 1 auto;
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
  .shelf-actions {
    flex: none;
    display: flex;
    align-items: center;
    gap: 2px;
  }
  .head-btn {
    flex: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    min-width: 40px;
    height: 40px;
    margin: 0;
    padding: 0 10px;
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
  .head-btn ha-icon {
    display: flex;
  }
  .head-btn.show-all {
    padding: 0 6px 0 12px;
    gap: 2px;
  }
  .head-btn.show-all ha-icon:dir(rtl) {
    transform: scaleX(-1);
  }
  .head-btn:hover {
    color: var(--primary-text-color);
    background: color-mix(in srgb, var(--primary-text-color) 6%, transparent);
  }
  .head-btn:active {
    background: color-mix(in srgb, var(--primary-text-color) 12%, transparent);
  }
  .head-btn:focus-visible {
    ${focusRingRule}
  }
  .head-btn[aria-disabled="true"] {
    cursor: progress;
  }
  /* Narrow column: the shuffle button keeps its icon (its name stays in aria-label). */
  @container shelf (max-width: 459px) {
    .head-btn.shuffle .label {
      display: none;
    }
  }

  /* Track rows: columns of four that scroll sideways; 1 (with a peek of the next), 2 or 3 visible. */
  .tracks {
    display: grid;
    grid-auto-flow: column;
    grid-template-rows: repeat(4, auto);
    grid-auto-columns: 86%;
    column-gap: 12px;
    scroll-padding-inline: calc(var(--collection-pad) - 8px);
    padding: 0 calc(var(--collection-pad) - 8px) 4px;
  }
  .tracks > * {
    min-width: 0;
  }
  @container shelf (min-width: 560px) {
    .tracks {
      grid-auto-columns: calc((100% - 12px) / 2);
    }
  }
  @container shelf (min-width: 860px) {
    .tracks {
      grid-auto-columns: calc((100% - 24px) / 3);
    }
  }

  /* Tile grid: wraps over the full width; the tiles (about 150–200 px, room for longer names) fill each line. */
  .grid,
  .sk-grid {
    --grid-cols: 2;
    --massha-tile-size: calc((100cqi - 2 * (var(--collection-pad) - 6px) - (var(--grid-cols) - 1) * 4px) / var(--grid-cols));
    display: grid;
    grid-template-columns: repeat(var(--grid-cols), var(--massha-tile-size));
    gap: 4px;
    padding: 0 calc(var(--collection-pad) - 6px) 4px;
  }
  @container shelf (min-width: 440px) {
    .grid,
    .sk-grid {
      --grid-cols: 3;
    }
  }
  @container shelf (min-width: 620px) {
    .grid,
    .sk-grid {
      --grid-cols: 4;
    }
  }
  @container shelf (min-width: 800px) {
    .grid,
    .sk-grid {
      --grid-cols: 5;
    }
  }
  @container shelf (min-width: 980px) {
    .grid,
    .sk-grid {
      --grid-cols: 6;
    }
  }
  @container shelf (min-width: 1160px) {
    .grid,
    .sk-grid {
      --grid-cols: 7;
    }
  }
  @container shelf (min-width: 1340px) {
    .grid,
    .sk-grid {
      --grid-cols: 8;
    }
  }
  .more-row {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    padding: 8px var(--collection-pad) 4px;
  }
  .more-row .msg {
    color: var(--secondary-text-color);
    font-size: 0.875rem;
    text-align: center;
    overflow-wrap: anywhere;
  }

  /* Skeletons (first load): same size as the real tiles and rows, calm pulse. */
  .sk-tracks {
    display: grid;
    grid-auto-flow: column;
    grid-template-rows: repeat(4, auto);
    grid-auto-columns: 86%;
    column-gap: 12px;
    overflow: hidden;
    padding: 0 calc(var(--collection-pad) - 8px);
  }
  @container shelf (min-width: 560px) {
    .sk-tracks {
      grid-auto-columns: calc((100% - 12px) / 2);
    }
  }
  @container shelf (min-width: 860px) {
    .sk-tracks {
      grid-auto-columns: calc((100% - 24px) / 3);
    }
  }

  /* A short note inside a shelf (e.g. no stations of your own yet). */
  .note {
    margin: 0;
    padding: 4px var(--collection-pad) 8px;
    color: var(--secondary-text-color);
    font-size: 0.875rem;
    line-height: 1.45;
  }
`;
