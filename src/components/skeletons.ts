// Loading placeholders match the height and artwork geometry of real media rows.
import { html } from "lit";

export function skeletonRows(count: number) {
  return Array.from({ length: count }, () => html`<div class="sk-row">
    <div class="sk-cover"></div>
    <div class="sk-lines"><div class="sk-line"></div><div class="sk-line short"></div></div>
  </div>`);
}
