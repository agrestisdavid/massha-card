import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import context from "../../src/i18n/context.ts";
import en from "../../src/i18n/en.ts";
import { createTranslator } from "../../src/i18n/index.ts";
import { languages } from "../../src/i18n/languages.ts";
import { catalogLayout, packCatalog } from "../../src/i18n/schema.ts";
import { loadCatalogs, placeholderCatalog, readCatalog, validateCatalog } from "../../tools/i18n/catalogs.mjs";

describe("locale sources", () => {
  it("validates every supplied file; untranslated languages are reported separately", async () => {
    const { entries, errors, missing } = await loadCatalogs();
    assert.deepEqual(errors, []);
    assert.ok(entries.has("de") && entries.has("en-GB"));
    assert.equal(entries.size + missing.length + 1, 65);
  });

  it("gives translators context and explains placeholders for each English key", () => {
    assert.deepEqual(Object.keys(context).sort(), Object.keys(en).sort());
    for (const [key, value] of Object.entries(en)) {
      assert.ok(context[key]?.trim(), key);
      for (const name of value.match(/\{\w+\}/g) ?? []) assert.ok(context[key].includes(name), `${key}: ${name}`);
    }
  });

  it("describes the visible switch and both accessible uses of the queue label", () => {
    assert.match(context["search.library_only"], /visible caption.*switch.*~\d+ characters/i);
    assert.match(context["now-playing-full.queue"], /accessible name.*icon.*queue region/i);
    assert.match(context["common.label.explicit"], /accessible name.*visible badge is always E/i);
    assert.match(context["library.detail.tracks_title"], /accessible name.*not a visible heading/i);
    assert.match(context["queue.loading.more"], /earlier or later tracks/i);
  });

  it("guides RTL translators to the correct home-link position and keeps Arabic neutral", async () => {
    assert.match(context["editor.helper.home_title"], /top of the card.*left in LTR and right in RTL/);
    const { entries } = await loadCatalogs();
    const hint = entries.get("ar")?.["editor.helper.home_title"];
    if (hint !== undefined) {
      assert.match(hint, /أعلى البطاقة/);
      assert.doesNotMatch(hint, /اليسار|اليمين/);
    }
  });

  it("rejects missing and extra keys, empty text, changed whitespace and placeholders; accepts typographic quotes", () => {
    const data = placeholderCatalog("de", en);
    delete data["common.tab.search"];
    data["extra.key"] = "Extra";
    data["common.tab.library"] = " ";
    data["common.tab.speakers"] = " Lautsprecher";
    data["common.error.service"] = "Fehlgeschlagen: {msg}";
    data["library.empty.filter"] = "In «{category}» passt nichts zu «{query}».";
    const { errors, warnings } = validateCatalog("de", data, en);
    for (const key of ["common.tab.search", "extra.key", "common.tab.library", "common.tab.speakers", "common.error.service"]) {
      assert.ok(errors.some(line => line.includes(key)), key);
    }
    assert.ok(!errors.some(line => line.includes("library.empty.filter")));
    assert.ok(!warnings.some(line => line.includes("common.card.name")), "brand allowed");
    assert.ok(warnings.some(line => line.includes("common.action.play") && line.includes("same as English")));
    assert.ok(warnings.some(line => line.includes("library.empty.filter") && line.includes("same as English")) === false);
    assert.match(validateCatalog("en-GB", { "common.tab.search": "A deliberately overlong search entry" }, en).warnings[0], /chars/);
  });

  it("allows sparse regional messages, but replaces plural families as a unit", () => {
    assert.deepEqual(validateCatalog("en-GB", { "common.tab.favorites": "Favourites" }, en).errors, []);
    assert.match(validateCatalog("en-GB", { "favorites.count.one": "{count} favourite" }, en).errors[0], /favorites.count.other/);
    assert.match(validateCatalog("ja", { "queue.short.one": "{count}" }, en).errors.at(-1), /unsupported plural category/);
    assert.match(validateCatalog("ar", { "queue.short.other": "{count}" }, en).errors.join("\n"), /missing queue\.short\.zero/);
  });

  it("only parses one literal, flat dictionary; rejects duplicate and dynamic values", async () => {
    const directory = await mkdtemp(join(tmpdir(), "massha-i18n-"));
    try {
      const file = join(directory, "source.ts");
      for (const [source, expected] of [
        ['export default { "a.b": "One", "a.b": "Two" };', /duplicate/],
        ['export default { "a.b": 2 };', /plain string/],
        ['export default { "a.b": { other: "No" } };', /plain string/],
        ['export default { "a.b": makeText() };', /plain string/],
        ['globalThis.sideEffect(); export default { "a.b": "No" };', /single default export/],
      ]) {
        await writeFile(file, source);
        await assert.rejects(() => readCatalog(file), expected);
      }
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});

describe("cardinal grammar across the frontend language list", () => {
  const { families } = catalogLayout(en);
  for (const code of languages) it(`${code}: exact plural categories and selection for sample counts`, () => {
    const locale = code === "pt" ? "pt-PT" : code;
    const expected = new Intl.PluralRules(locale);
    const categories = expected.resolvedOptions().pluralCategories;
    const catalog = placeholderCatalog(code, en);
    for (const family of families) assert.deepEqual(
      Object.keys(catalog).filter(key => key.startsWith(`${family}.`)).map(key => key.slice(family.length + 1)).sort(),
      [...categories].sort(), family,
    );
    assert.deepEqual(validateCatalog(code, catalog, en).errors, []);
    const tagged = Object.fromEntries(categories.map(category => [`queue.short.${category}`, category]));
    const { plural } = createTranslator({ [code]: packCatalog(tagged) });
    const digits = new Intl.NumberFormat(locale, { useGrouping: false });
    for (const n of [0, 1, 2, 3, 5, 6, 11, 12, 21, 22, 99, 101, 1000000, 0.1, 1.2, 2.5]) {
      const category = expected.select(n);
      assert.equal(plural({ language: code }, "queue.short", n), code === "en"
        ? en[`queue.short.${category}`].replace("{count}", digits.format(n)) : category, `${code} count ${n}`);
    }
  });
});
