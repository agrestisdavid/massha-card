// Roving keyboard focus for horizontal media rows and wrapping tile grids.

import type { MasshaMediaTile } from "./media-tile.ts";

export class TileFocus {
  private readonly indices = new Map<string, number>();

  index(id: string, count: number): number {
    return Math.min(this.indices.get(id) ?? 0, count - 1);
  }

  reset(id: string): void {
    this.indices.delete(id);
  }

  select(id: string, index: number, tiles: MasshaMediaTile[]): void {
    this.indices.set(id, index);
    tiles.forEach((tile, i) => { tile.focusable = i === index; });
  }

  focusIn(ev: FocusEvent, id: string): void {
    const { tiles, index } = this.target(ev);
    if (index >= 0) this.select(id, index, tiles);
  }

  keyDown(ev: KeyboardEvent, id: string, grid = false): void {
    const { container, tiles, index } = this.target(ev);
    if (index < 0) return;
    const rtl = getComputedStyle(container).direction === "rtl";
    let next: number;
    switch (ev.key) {
      case "ArrowRight": next = index + (rtl ? -1 : 1); break;
      case "ArrowLeft": next = index + (rtl ? 1 : -1); break;
      case "Home": next = 0; break;
      case "End": next = tiles.length - 1; break;
      case "ArrowDown":
      case "ArrowUp":
        if (!grid) return;
        next = verticalNeighbour(tiles, index, ev.key === "ArrowDown" ? 1 : -1);
        break;
      default: return;
    }
    ev.preventDefault();
    next = Math.max(0, Math.min(tiles.length - 1, next));
    this.select(id, next, tiles);
    tiles[next]!.focus();
  }

  private target(ev: Event) {
    const container = ev.currentTarget as HTMLElement;
    const tiles = [...container.querySelectorAll("massha-media-tile")];
    const path = ev.composedPath();
    return { container, tiles, index: tiles.findIndex((tile) => path.includes(tile)) };
  }
}

/**
 * Tile above/below `index` in a wrapping grid: the nearest tile (by its center) in the next
 * visual row in `direction` (1 down, -1 up). Without layout (all at the same spot) it moves by
 * one, like left/right.
 */
export function verticalNeighbour(tiles: readonly Element[], index: number, direction: 1 | -1): number {
  const rects = tiles.map((tile) => tile.getBoundingClientRect());
  const here = rects[index]!;
  const rows = [...new Set(rects.map((r) => Math.round(r.top)))].sort((a, b) => a - b);
  if (rows.length <= 1 && here.width === 0) return index + direction;
  const row = rows.indexOf(Math.round(here.top)) + direction;
  if (row < 0 || row >= rows.length) return index;
  const top = rows[row]!;
  const centre = here.left + here.width / 2;
  let best = index;
  let bestDistance = Infinity;
  rects.forEach((r, i) => {
    if (Math.round(r.top) !== top) return;
    const distance = Math.abs(r.left + r.width / 2 - centre);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = i;
    }
  });
  return best;
}
