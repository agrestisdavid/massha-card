// Stand-ins for Home Assistant frontend elements in the preview (dev only):
// <ha-card> with HA's card styles and <ha-icon> rendering mdi paths from @mdi/js.

import * as mdi from "/node_modules/@mdi/js/mdi.js";

if (!customElements.get("ha-card")) {
  class HaCard extends HTMLElement {
    constructor() {
      super();
      const root = this.attachShadow({ mode: "open" });
      root.innerHTML = `<style>
        :host {
          display: block;
          position: relative;
          box-sizing: border-box;
          background: var(--ha-card-background, var(--card-background-color));
          border-radius: var(--ha-card-border-radius, 12px);
          border-width: var(--ha-card-border-width, 1px);
          border-style: solid;
          border-color: var(--ha-card-border-color, var(--divider-color));
          box-shadow: var(--ha-card-box-shadow, none);
          color: var(--primary-text-color);
          font-family: var(--ha-font-family-body);
        }
      </style><slot></slot>`;
    }
  }
  customElements.define("ha-card", HaCard);
}

function pathFor(icon) {
  if (typeof icon !== "string" || !icon.startsWith("mdi:")) return undefined;
  const name = "mdi" + icon.slice(4).split("-").map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join("");
  return mdi[name];
}

if (!customElements.get("ha-icon")) {
  class HaIcon extends HTMLElement {
    static get observedAttributes() {
      return ["icon"];
    }
    constructor() {
      super();
      this.attachShadow({ mode: "open" });
    }
    set icon(value) {
      this.setAttribute("icon", value);
    }
    get icon() {
      return this.getAttribute("icon");
    }
    connectedCallback() {
      this.render();
    }
    attributeChangedCallback() {
      this.render();
    }
    render() {
      const path = pathFor(this.icon);
      const body = path
        ? `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"></path></svg>`
        : `<span class="missing" title="${this.icon ?? ""}">?</span>`;
      this.shadowRoot.innerHTML = `<style>
        :host { display: inline-flex; align-items: center; justify-content: center; vertical-align: middle; fill: currentColor; }
        svg { width: var(--mdc-icon-size, 24px); height: var(--mdc-icon-size, 24px); display: block; }
        .missing { width: var(--mdc-icon-size, 24px); height: var(--mdc-icon-size, 24px); display: inline-flex; align-items: center; justify-content: center; border: 1px dashed currentColor; border-radius: 4px; font-size: 12px; }
      </style>${body}`;
      if (!path && this.icon) console.warn("preview: unknown icon", this.icon);
    }
  }
  customElements.define("ha-icon", HaIcon);
}
