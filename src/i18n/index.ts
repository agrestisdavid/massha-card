// Tiny i18n helper. Every UI file has its own dictionary module with `en` (canonical keys)
// and `de`. The language comes from hass.locale.language; fallback is English.

import type { HomeAssistant } from "../types.ts";

export type Language = "en" | "de";
type Strings = Record<string, string>;

/** `de` must provide every key of `en` (checked by the compiler). */
export interface Translations<T extends Strings> {
  en: T;
  de: { [K in keyof T]: string };
}

export function languageOf(hass: Pick<HomeAssistant, "locale" | "language"> | undefined): Language {
  const raw = (hass?.locale?.language ?? hass?.language ?? "en").toLowerCase();
  return raw.split(/[-_]/)[0] === "de" ? "de" : "en";
}

/** Replaces `{name}` placeholders. Unknown placeholders stay as they are. */
export function format(template: string, vars?: Record<string, string | number>): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, key: string) =>
    Object.hasOwn(vars, key) ? String(vars[key]) : match,
  );
}

type Localize<T extends Strings> = (
  hass: Pick<HomeAssistant, "locale" | "language"> | undefined,
  key: keyof T & string,
  vars?: Record<string, string | number>,
) => string;

export function createLocalize<T extends Strings>(translations: Translations<T>): Localize<T> {
  return (hass, key, vars) => {
    const lang = languageOf(hass);
    const text = translations[lang][key] ?? translations.en[key] ?? key;
    return format(text, vars);
  };
}
