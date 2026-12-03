// Language codes and RTL flags from Home Assistant's frontend translation metadata.
import type { HomeAssistant } from "../types.ts";

export const languages = [
  "af", "ar", "bg", "bn", "bs", "ca", "cs", "cy", "da", "de", "el", "en", "en-GB", "eo",
  "es", "es-419", "et", "eu", "fa", "fi", "fy", "fr", "ga", "gl", "gsw", "he", "hi", "hr", "hu",
  "hy", "id", "it", "is", "ja", "ka", "ko", "lb", "lt", "lv", "mk", "ml", "ms", "nl", "nb", "nn",
  "pl", "pt", "pt-BR", "ro", "ru", "sk", "sl", "sr", "sr-Latn", "sv", "sq", "ta", "te", "th", "tr",
  "uk", "ur", "vi", "zh-Hans", "zh-Hant",
] as const;

export type Language = (typeof languages)[number];
export type LocaleSource = Pick<HomeAssistant, "locale" | "language"> | undefined;

const codes = new Map<string, Language>(languages.map(lang => [lang.toLowerCase(), lang]));
const aliases = new Map<string, Language>([
  ["zh", "zh-Hans"], ["zh-cn", "zh-Hans"], ["zh-sg", "zh-Hans"],
  ["zh-tw", "zh-Hant"], ["zh-hk", "zh-Hant"], ["zh-mo", "zh-Hant"],
  ["no", "nb"], ["iw", "he"],
]);
const rtl = new Set<Language>(["ar", "fa", "he", "ur"]);

export const sparseLanguages = ["en-GB", "es-419", "gsw"] as const;
export type SparseLanguage = (typeof sparseLanguages)[number];

const bases: Partial<Record<Language, Language>> = {
  "en-GB": "en", "es-419": "es", gsw: "de", "pt-BR": "pt", "sr-Latn": "sr",
};

/** Try the exact code, aliases, then progressively shorter codes (including their aliases). */
export function resolveLanguage(language?: string): Language {
  let code = language?.trim().toLowerCase().replaceAll("_", "-") ?? "";
  while (code) {
    const known = codes.get(code) ?? aliases.get(code);
    if (known) return known;
    const cut = code.lastIndexOf("-");
    if (cut < 0) break;
    code = code.slice(0, cut);
  }
  return "en";
}

export function languageOf(hass: LocaleSource): Language {
  return resolveLanguage(hass?.locale?.language || hass?.language);
}

export function fallbackLanguages(language: Language): readonly Language[] {
  if (language === "en") return [language];
  const base = bases[language];
  return base && base !== "en" ? [language, base, "en"] : [language, "en"];
}

/** Home Assistant uses `pt` for Portugal, whereas generic CLDR `pt` uses Brazilian rules. */
export function intlLocale(language: Language): string {
  return language === "pt" ? "pt-PT" : language;
}

export function directionOf(language: Language): "rtl" | "ltr" {
  return rtl.has(language) ? "rtl" : "ltr";
}

/** Scope attributes to this card or editor; Home Assistant controls the document's direction. */
export function setLocaleAttributes(host: HTMLElement, hass: LocaleSource): void {
  const lang = languageOf(hass);
  if (host.lang !== lang) host.lang = lang;
  const dir = directionOf(lang);
  if (host.dir !== dir) host.dir = dir;
}
