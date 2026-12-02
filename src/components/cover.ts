// <massha-cover>: lazily loaded artwork with a theme-colored placeholder icon.
// Size via CSS: --massha-cover-size (default 48px), --massha-cover-radius (default 6px).
// - The placeholder icon stays until the image has loaded; the image lies above it and fades
//   in on `load` (no fade with prefers-reduced-motion). A failed image keeps the icon.
// - `http:` images on an `https:` page (mixed content, e.g. MA image proxy URLs in the LAN)
//   are not requested at all: the icon shows at once.

import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { SURFACE } from "./styles.ts";
import { keyed } from "lit/directives/keyed.js";
import { DEFAULT_IMAGE_SIZE, isMixedContent, smallImage } from "../core/image.ts";

/** What the cover shows: icon only, icon while the image loads, or the loaded image. */
type CoverState = "icon" | "loading" | "loaded";

export class MasshaCover extends LitElement {
  static override properties = {
    src: {},
    size: { type: Number },
    icon: {},
    alt: {},
    round: { type: Boolean, reflect: true },
    _failed: { state: true },
    _loaded: { state: true },
  };

  /** Image URL (Apple artwork is shrunk to `size`). */
  declare src: string | null | undefined;
  /** Requested pixel size for Apple artwork. */
  declare size: number;
  /** Placeholder icon (mdi:…). */
  declare icon: string;
  /** Alt text; empty means decorative. */
  declare alt: string;
  /** Circular shape (artists). */
  declare round: boolean;
  declare _failed: boolean;
  declare _loaded: boolean;

  /** URL of the last render; a different one resets the load state. */
  private lastUrl: string | undefined;

  constructor() {
    super();
    this.size = DEFAULT_IMAGE_SIZE;
    this.icon = "mdi:music-note";
    this.alt = "";
    this.round = false;
    this._failed = false;
    this._loaded = false;
  }

  /** URL that is requested, or undefined (no image, mixed content). */
  get url(): string | undefined {
    const url = smallImage(this.src, this.size);
    return url && !isMixedContent(url) ? url : undefined;
  }

  /** Current display state (for tests and the preview). */
  get coverState(): CoverState {
    if (!this.url || this._failed) return "icon";
    return this._loaded ? "loaded" : "loading";
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (!changed.has("src") && !changed.has("size")) return;
    const url = this.url;
    if (url !== this.lastUrl) {
      // A new image starts with the icon again.
      this.lastUrl = url;
      this._failed = false;
      this._loaded = false;
    }
  }

  private onLoad(ev: Event): void {
    // A replaced <img> (new URL) may still report its old request: ignore it.
    if ((ev.currentTarget as Element).isConnected) this._loaded = true;
  }

  private onError(ev: Event): void {
    if ((ev.currentTarget as Element).isConnected) this._failed = true;
  }

  protected override render() {
    const url = this.url;
    const showImage = Boolean(url) && !this._failed;
    const loaded = showImage && this._loaded;
    const labelled = Boolean(this.alt) && !showImage;
    return html`<div
        class="placeholder ${loaded ? "hidden" : ""}"
        role=${labelled ? "img" : nothing}
        aria-label=${labelled ? this.alt : nothing}
        aria-hidden=${labelled ? nothing : "true"}
      >
        <ha-icon icon=${this.icon}></ha-icon>
      </div>
      ${showImage
        ? keyed(
            url,
            html`<img
              class=${loaded ? "loaded" : ""}
              src=${url!}
              alt=${this.alt}
              loading="lazy"
              decoding="async"
              draggable="false"
              @load=${this.onLoad}
              @error=${this.onError}
            />`,
          )
        : nothing}`;
  }

  static override styles = css`
    :host {
      position: relative;
      display: block;
      flex: none;
      width: var(--massha-cover-size, 48px);
      height: var(--massha-cover-size, 48px);
      border-radius: var(--massha-cover-radius, 6px);
      overflow: hidden;
      background: ${SURFACE};
      container-type: inline-size;
    }
    :host([round]) {
      border-radius: 50%;
    }
    img {
      position: absolute;
      inset: 0;
      display: block;
      width: 100%;
      height: 100%;
      object-fit: cover;
      opacity: 0;
      transition: opacity 160ms ease-out;
    }
    img.loaded {
      opacity: 1;
    }
    .placeholder {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 100%;
      height: 100%;
      color: var(--secondary-text-color);
      transition: opacity 160ms ease-out;
    }
    /* Hidden once the image is there (transparent artwork must not show the icon). */
    .placeholder.hidden {
      opacity: 0;
    }
    .placeholder ha-icon {
      --mdc-icon-size: 45cqi;
      display: flex;
    }
    @media (prefers-reduced-motion: reduce) {
      img,
      .placeholder {
        transition: none;
      }
    }
  `;
}

if (!customElements.get("massha-cover")) customElements.define("massha-cover", MasshaCover);

declare global {
  interface HTMLElementTagNameMap {
    "massha-cover": MasshaCover;
  }
}
