import { html } from "lit";
import { SUBTITLE_SEPARATOR } from "../api/normalize.ts";
import { directionOf, languageOf, type LocaleSource } from "../i18n/languages.ts";

let directionProbe: HTMLElement | undefined;

/** Use HTML's first-strong algorithm without laying out a second box. */
function isLtr(text: string): boolean {
  const probe = directionProbe ??= document.createElement("bdi");
  probe.textContent = text;
  return probe.matches(":dir(ltr)");
}

/** The caller's dir="auto" line follows the metadata (including its ellipsis side). */
export function mediaLine(hass: LocaleSource, text: string, status: string) {
  if (!text || !status) return status || text;
  // Preserve a single text run for LTR text in an LTR card: splitting it changes spacing.
  // Where :dir() isn't supported, isolation still gives the correct direction.
  if (directionOf(languageOf(hass)) === "ltr" && CSS.supports("selector(:dir(ltr))") && isLtr(status) && isLtr(text)) {
    return `${status}${SUBTITLE_SEPARATOR}${text}`;
  }
  return html`<bdi>${status}</bdi>${SUBTITLE_SEPARATOR}${text}`;
}
