import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { categoryWord, itemName, t } from "../../src/i18n/common.ts";
import en from "../../src/i18n/en.ts";
import { createTranslator, formatNumber, languageOf } from "../../src/i18n/index.ts";
import { directionOf, fallbackLanguages, intlLocale, languages, resolveLanguage } from "../../src/i18n/languages.ts";
import { packCatalog } from "../../src/i18n/schema.ts";
import { tp as queuePlural } from "../../src/i18n/queue.ts";

const source = (language: string) => ({ locale: { language } });

describe("locale negotiation", () => {
  it("recognizes the frontend's 65 canonical codes case-insensitively", () => {
    assert.equal(new Set(languages).size, 65);
    for (const code of languages) assert.equal(resolveLanguage(code.toUpperCase()), code);
    assert.deepEqual(languages.filter(code => directionOf(code) === "rtl"), ["ar", "fa", "he", "ur"]);
  });

  const matches = {
    zh: "zh-Hans", "zh-CN": "zh-Hans", "zh-SG": "zh-Hans", "zh-TW": "zh-Hant", "zh-HK": "zh-Hant", "zh-MO": "zh-Hant",
    no: "nb", iw: "he", "pt_BR": "pt-BR", "ES_419": "es-419", "SR_LATN": "sr-Latn", "en_GB": "en-GB",
    "fr-CA": "fr", "de-CH": "de", "zh-Hant-TW": "zh-Hant", "iw-IL": "he", "sr_Latn_RS": "sr-Latn",
    "xx-ZZ": "en", "": "en", constructor: "en",
  } as const;
  for (const [incoming, expected] of Object.entries(matches)) {
    it(`resolves ${JSON.stringify(incoming)} to ${expected}`, () => assert.equal(resolveLanguage(incoming), expected));
  }

  it("prefers HA's locale; uses the legacy property only if the locale is not set", () => {
    assert.equal(languageOf({ locale: { language: "es-419" }, language: "de" }), "es-419");
    assert.equal(languageOf({ locale: { language: "xx" }, language: "de" }), "en");
    assert.equal(languageOf({ locale: { language: "" }, language: "de" }), "de");
    assert.equal(languageOf({ language: "de" }), "de");
    assert.equal(languageOf(undefined), "en");
  });
});

describe("catalog lookup", () => {
  it("falls back per key from the requested catalog to its base and then English", () => {
    const { text } = createTranslator({
      "es-419": packCatalog({ "common.tab.speakers": "Regional" }),
      es: packCatalog({ "common.tab.speakers": "Base speakers", "common.tab.favorites": "Base favorites" }),
    });
    assert.equal(text(source("es-419"), "common.tab.speakers"), "Regional");
    assert.equal(text(source("es-419"), "common.tab.favorites"), "Base favorites");
    assert.equal(text(source("es-419"), "common.tab.search"), en["common.tab.search"]);
    assert.equal(text(source("es-MX"), "common.tab.speakers"), "Base speakers");
    assert.equal(t(source("gsw"), "tab.search"), "Suche");
    assert.equal(t(source("en-gb"), "tab.favorites"), "Favourites");
    assert.equal(t(source("en-gb"), "tab.search"), "Search");
    assert.deepEqual(fallbackLanguages("zh-Hant"), ["zh-Hant", "en"]);
    assert.deepEqual(fallbackLanguages("pt-BR"), ["pt-BR", "pt", "en"]);
    assert.deepEqual(fallbackLanguages("sr-Latn"), ["sr-Latn", "sr", "en"]);
  });

  it("uses each fallback catalog's grammar, but the resolved locale's digits", () => {
    const { plural } = createTranslator({
      ar: packCatalog({ "queue.short.two": "dual: {count}", "queue.short.other": "other: {count}" }),
      es: packCatalog({ "queue.short.one": "base one: {count}", "queue.short.other": "base other: {count}" }),
    });
    const ar = source("ar");
    assert.equal(plural(ar, "queue.short", 2), `dual: ${formatNumber(ar, 2)}`);
    assert.equal(plural(ar, "queue.short", 3), `other: ${formatNumber(ar, 3)}`);
    assert.equal(plural(ar, "queue.list.label", 2), `Queue, ${formatNumber(ar, 2)} tracks`);
    assert.equal(plural(source("fr"), "queue.short", 0), "0 tracks");
    assert.equal(plural(source("es-419"), "queue.short", 1), "base one: 1");
    assert.equal(queuePlural(source("de"), "short", 1), "1 Titel");
    assert.equal(queuePlural(source("en"), "short", 2, "2+"), "2+ tracks");
  });

  it("uses the distinct European and Brazilian Portuguese forms for 0, 1 and 2", () => {
    const { plural } = createTranslator({
      pt: packCatalog({ "queue.short.one": "PT one: {count}", "queue.short.other": "PT other: {count}" }),
      "pt-BR": packCatalog({ "queue.short.one": "BR one: {count}", "queue.short.other": "BR other: {count}" }),
    });
    assert.deepEqual([0, 1, 2].map(n => plural(source("pt"), "queue.short", n)), ["PT other: 0", "PT one: 1", "PT other: 2"]);
    assert.deepEqual([0, 1, 2].map(n => plural(source("pt-BR"), "queue.short", n)), ["BR one: 0", "BR one: 1", "BR other: 2"]);
    assert.equal(intlLocale("pt"), "pt-PT");
    assert.equal(intlLocale("pt-BR"), "pt-BR");
    assert.equal(formatNumber(source("pt"), 1234.5), new Intl.NumberFormat("pt-PT", { useGrouping: false }).format(1234.5));
    assert.equal(formatNumber(source("pt-BR"), 1234.5), new Intl.NumberFormat("pt-BR", { useGrouping: false }).format(1234.5));
  });

  it("localizes numbers, not media names or preformatted times", () => {
    const fa = source("fa");
    const expected = new Intl.NumberFormat("fa", { useGrouping: false }).format(1234);
    assert.notEqual(expected, "1234");
    assert.equal(queuePlural(fa, "short", 1234), `${expected} tracks`);
    assert.equal(formatNumber(source("en"), 1234), "1234");
    assert.equal(formatNumber(source("de"), 1234), "1234");
    const { text } = createTranslator({});
    assert.equal(text(fa, "now-playing-full.progress", { position: "2:15", duration: "5:34" }), "2:15 of 5:34");
  });

  it("uses sentence forms without altering standalone labels or title casing", () => {
    assert.equal(categoryWord(source("en"), "types.podcasts"), "podcasts");
    assert.equal(t(source("en"), "types.podcasts"), "Podcasts");
    assert.equal(categoryWord(source("de"), "types.albums"), "Alben");
    assert.equal(itemName(source("en"), { mediaType: "album", name: "ABC" }), "album ABC");
    assert.equal(itemName(source("de"), { mediaType: "album", name: "ABC" }), "Album ABC");
    assert.equal(itemName(source("en"), { mediaType: "track", name: "ABC" }), "ABC");
  });
});
