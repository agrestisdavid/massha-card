import en from "./en.ts";
import type { Language } from "./languages.ts";

export const pluralCategories = ["zero", "one", "two", "few", "many", "other"] as const;
export type PluralCategory = (typeof pluralCategories)[number];
export type EnglishKey = keyof typeof en;
export type PluralKey = EnglishKey extends infer K ? K extends `${infer Base}.other` ? Base : never : never;
export type TextKey = Exclude<EnglishKey, `${PluralKey}.${PluralCategory}`>;
export type PluralVariantKey = `${PluralKey}.${PluralCategory}`;
export type CatalogKey = TextKey | PluralVariantKey;

/** All ordinary keys are required. i18n:check checks the exact plural forms for each locale. */
export type CompleteLocale = Record<TextKey, string> & Partial<Record<PluralVariantKey, string>>;
/** Overrides only; restricted to the locales in sparseLanguages by i18n:check. */
export type RegionalLocale = Partial<CompleteLocale>;
export type Catalogs = Partial<Record<Language, readonly (string | null)[]>>;

export function catalogLayout(english: Readonly<Record<string, string>>) {
  const keys = Object.keys(english);
  const families = keys.filter(key => key.endsWith(".other")).map(key => key.slice(0, -6));
  const variants = new Set(families.flatMap(key => pluralCategories.map(category => `${key}.${category}`)));
  return {
    families,
    textKeys: keys.filter(key => !variants.has(key)),
    // Keep English's order and append the plural forms English itself does not use.
    keys: [...keys, ...[...variants].filter(key => !Object.hasOwn(english, key))],
  };
}

export const catalogKeys = catalogLayout(en).keys as readonly CatalogKey[];

export function packCatalog(locale: Readonly<Record<string, string>>, keys: readonly string[] = catalogKeys): (string | null)[] {
  const values = keys.map(key => locale[key] ?? null);
  while (values.length && values.at(-1) === null) values.pop();
  return values;
}
