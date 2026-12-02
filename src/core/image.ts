// Image URL helpers. Apple Music artwork (mzstatic CDN) encodes the size in the last path
// segment, e.g. ".../1000x1000bb.jpg", ".../600x600cc.jpg" or ".../1000x1000SC.FPESS05.jpg?l=de".
// The card always requests a small square "bb" (bounding box) rendition.

const MZSTATIC = /^(https?:\/\/[^/?#]*\bmzstatic\.com\/[^?#]*\/)([^/?#]+)([?#].*)?$/i;
const SIZE_SEGMENT = /^(?:\d+|\{w\})x(?:\d+|\{h\})[A-Za-z0-9.-]*\.(?:jpe?g|png|webp)$/i;

export const DEFAULT_IMAGE_SIZE = 300;

/**
 * True for an `http:` image on an `https:` page. Browsers block or warn about such mixed
 * content (e.g. Music Assistant image proxy URLs in the LAN), so the card does not load it.
 */
export function isMixedContent(url: string | null | undefined, protocol: string | undefined = globalThis.location?.protocol): boolean {
  return Boolean(url && protocol === "https:" && /^http:/i.test(url.trim()));
}

/**
 * Rewrites Apple artwork URLs to `<size>x<size>bb.jpg`. Other URLs (HA proxy, MA image
 * proxy, data URIs, …) are returned unchanged.
 */
export function smallImage(url: string, size?: number): string;
export function smallImage(url: string | null | undefined, size?: number): string | undefined;
export function smallImage(url: string | null | undefined, size: number = DEFAULT_IMAGE_SIZE): string | undefined {
  if (!url) return undefined;
  const match = MZSTATIC.exec(url);
  if (!match || !SIZE_SEGMENT.test(match[2] ?? "")) return url;
  const px = Math.max(1, Math.round(size));
  return `${match[1]}${px}x${px}bb.jpg${match[3] ?? ""}`;
}
