import { catalogs } from "./catalogs.ts";
import en from "./en.ts";
import { fallbackLanguages, intlLocale, languageOf, type Language, type LocaleSource } from "./languages.ts";
import { catalogKeys, type CatalogKey, type Catalogs, type EnglishKey, type PluralKey, type TextKey } from "./schema.ts";

export { languageOf } from "./languages.ts";

const indices = new Map(catalogKeys.map((key, index) => [key, index]));
const numbers = new Map<Language, Intl.NumberFormat>();
const plurals = new Map<Language, Intl.PluralRules>();
const fallback = new Map<Language, readonly Language[]>();
function cached<T>(map: Map<Language, T>, lang: Language, create: (language: Language) => T): T {
  if (!map.has(lang)) map.set(lang, create(lang));
  return map.get(lang)!;
}

function numberText(value: number, lang: Language): string {
  // Match the existing ungrouped counts, indices and percentages while localizing the digits.
  return cached(numbers, lang, code => new Intl.NumberFormat(intlLocale(code), { useGrouping: false })).format(value);
}

export function formatNumber(hass: LocaleSource, value: number): string {
  return numberText(value, languageOf(hass));
}

type Variables = Readonly<Record<string, string | number>>;
/** Replaces named placeholders; leaves unknown ones and preformatted strings intact. */
export function format(template: string, vars?: Variables, language: Language = "en"): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, key: string) => {
    if (!Object.hasOwn(vars, key)) return match;
    const value = vars[key];
    return typeof value === "number" ? numberText(value, language) : value;
  });
}

/** Catalog lookup is pure so fallback behavior can be tested independently of bundling. */
export function createTranslator(data: Catalogs) {
  const lookup = (lang: Language, key: CatalogKey): string | undefined => lang === "en"
    ? en[key as EnglishKey]
    : data[lang]?.[indices.get(key)!] ?? undefined;
  return {
    text(hass: LocaleSource, key: TextKey, vars?: Variables): string {
      const lang = languageOf(hass);
      for (const candidate of cached(fallback, lang, fallbackLanguages)) {
        const value = lookup(candidate, key);
        if (value !== undefined) return format(value, vars, lang);
      }
      return key;
    },
    plural(hass: LocaleSource, key: PluralKey, count: number, displayCount: number | string = count): string {
      const lang = languageOf(hass);
      for (const candidate of cached(fallback, lang, fallbackLanguages)) {
        const category = cached(plurals, candidate, code => new Intl.PluralRules(intlLocale(code))).select(count);
        // A browser may ship different CLDR data from the builder. Fall back to the locale's
        // `other` form for a category it did not have when the catalog was authored.
        const value = lookup(candidate, `${key}.${category}`) ?? lookup(candidate, `${key}.other`);
        if (value !== undefined) return format(value, { count: displayCount }, lang);
      }
      return key;
    },
  };
}

const translator = createTranslator(catalogs);
type Namespace<K extends string> = K extends `${infer Area}.${string}` ? Area : never;
type Within<K, Area extends string> = K extends `${Area}.${infer Key}` ? Key : never;
export type Keys<Area extends Namespace<TextKey>> = Within<TextKey, Area>;

export function localizer<Area extends Namespace<TextKey>>(area: Area) {
  return (hass: LocaleSource, key: Keys<Area>, vars?: Variables): string =>
    translator.text(hass, `${area}.${key}` as TextKey, vars);
}

export function pluralizer<Area extends Namespace<PluralKey>>(area: Area) {
  return (hass: LocaleSource, key: Within<PluralKey, Area>, count: number, displayCount?: number | string): string =>
    translator.plural(hass, `${area}.${key}` as PluralKey, count, displayCount);
}
