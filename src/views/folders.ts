// Folders view: Music Assistant's browse tree, with its sources as the overview of the library's level stack.

import { html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { BROWSE_TREE_VERSION, browseTree } from "../core/capabilities.ts";
import { t } from "../i18n/library.ts";
import { t as tPanel } from "../i18n/panel.ts";
import { LIB_ICONS, MasshaLibrary } from "./library.ts";
import { BROWSE_ROOT } from "./library/detail.ts";

const TAG = "massha-folders";

export class MasshaFolders extends MasshaLibrary {
  private readonly root = this.newEntry(BROWSE_ROOT);

  protected override get heading(): string {
    return tPanel(this.hass, "nav.folders");
  }

  protected override ensureOverview(changed: PropertyValues<this>): void {
    this.ensureEntry(this.root, changed);
  }

  protected override renderOverview(hidden: boolean): TemplateResult {
    const { status, data } = this.root;
    const count = data?.kind === "folder" ? data.items.length : 0;
    // An older Home Assistant answers without the browse tree, which would look like "no folders".
    const missing = status === "ready" && count === 0 && !browseTree(this.hass);
    return html`<div class="view overview" ?hidden=${hidden}>
      <div class="head">
        <h2 class="section-heading" tabindex="-1">${this.heading}</h2>
        ${missing ? nothing : this.renderRefresh(this.root)}
      </div>
      <div class="scroll" @scroll=${this.onOverviewScroll}>
        ${missing ? this.renderMissing() : this.renderDetailBody(this.root, this.heading)}
      </div>
      <div class="visually-hidden" role="status">
        ${status === "loading" ? t(this.hass, "list.loading") : status === "ready" ? t(this.hass, "list.count", { count }) : ""}
      </div>
    </div>`;
  }

  private renderMissing(): TemplateResult {
    return html`<div class="placeholder state missing">
      <ha-icon icon=${LIB_ICONS.info}></ha-icon>
      <div class="title">${t(this.hass, "folders.missing.title")}</div>
      <div class="text">${t(this.hass, "folders.missing.text", { version: BROWSE_TREE_VERSION })}</div>
    </div>`;
  }
}

if (!customElements.get(TAG)) customElements.define(TAG, MasshaFolders);

declare global {
  interface HTMLElementTagNameMap {
    "massha-folders": MasshaFolders;
  }
}
